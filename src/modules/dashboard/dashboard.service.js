'use strict';
/**
 * Tableros de inicio. Cada bloque se calcula solo si el usuario tiene su permiso (y el plan, cuando aplica); los que no,
 * no aparecen en la respuesta. Las fechas "de hoy" y "del mes" son las de la zona horaria del conjunto.
 * Todas las consultas filtran por el conjunto además del RLS.
 */
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../../models');
const { localParts } = require('../../core/tz');
const { hasFeature } = require('../../middlewares/requireFeature');
const { ownUnitIds } = require('../../core/ownScope');
const expenses = require('../finance/expenses.service');
const announcements = require('../communications/announcements.service');
const planLimits = require('../../core/planLimits');

const sel = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
const one = async (sql, r) => (await sel(sql, r))[0] || {};
const can = (ctx, ...codes) => ctx.isPlatformAdmin || codes.some((c) => ctx.permissions.has(c));
const num = (v) => Number(v || 0);
const money = (v) => num(v).toFixed(2);

const OPEN_PQRS = `('new','in_review','in_progress','waiting_requester','reopened','escalated')`;
const OPEN_WO = `('draft','scheduled','assigned','in_progress','on_hold')`;

/** Parámetros comunes: conjunto, zona horaria, hoy y primer día del mes. */
function params(ctx) {
  const tz = ctx.timezone || 'America/Bogota';
  const today = localParts(new Date(), tz).date;
  return { c: ctx.complexId, tz, today, month: `${today.slice(0, 7)}-01` };
}

/** Día local de una columna timestamptz. */
const day = (col) => `(${col} AT TIME ZONE :tz)::date`;

// ------------------------------------------------------------------ bloques de la administración

const adminBlocks = {
  /** Consumo del plan de la empresa (inmuebles, usuarios, almacenamiento): solo para quien administra. */
  async plan(ctx) {
    if (!can(ctx, 'settings.view', 'users.invite') || !ctx.companyId) return undefined;
    return planLimits.usage(ctx.companyId);
  },

  async finance(ctx, p) {
    if (!can(ctx, 'invoices.create')) return undefined;
    const [r, pay, billed] = await Promise.all([
      one(`SELECT COALESCE(sum(total_balance),0) AS total, COALESCE(sum(overdue_balance),0) AS overdue, COALESCE(sum(overdue_over_90),0) AS over90,
             count(*) FILTER (WHERE overdue_balance > 0)::int AS "unitsInArrears" FROM v_unit_receivables WHERE complex_id = :c`, p),
      one(`SELECT COALESCE(sum(amount) FILTER (WHERE status = 'confirmed' AND payment_date >= :month),0) AS collected,
             count(*) FILTER (WHERE status = 'pending')::int AS pending FROM payments WHERE complex_id = :c AND deleted_at IS NULL`, p),
      one(`SELECT COALESCE(sum(total),0) AS billed, count(*) FILTER (WHERE status = 'draft')::int AS drafts FROM invoices
            WHERE complex_id = :c AND deleted_at IS NULL AND (status = 'draft' OR (issue_date >= :month AND status NOT IN ('void','draft')))`, p),
    ]);
    const billedMonth = num(billed.billed);
    return { totalBalance: money(r.total), overdueBalance: money(r.overdue), over90: money(r.over90), unitsInArrears: r.unitsInArrears || 0,
      collectedThisMonth: money(pay.collected), billedThisMonth: money(billedMonth), pendingPayments: pay.pending || 0, draftInvoices: billed.drafts || 0 };
  },

  async payables(ctx) {
    if (!can(ctx, 'expenses.view')) return undefined;
    return expenses.summary(ctx);
  },

  async occupancy(ctx, p) {
    if (!can(ctx, 'units.view')) return undefined;
    const rows = await sel(`SELECT occupancy_status AS status, count(*)::int AS n FROM units WHERE complex_id = :c AND deleted_at IS NULL AND is_active GROUP BY 1`, p);
    const by = Object.fromEntries(rows.map((r) => [r.status || 'unknown', r.n]));
    const total = rows.reduce((s, r) => s + r.n, 0);
    const occupied = (by.owner_occupied || 0) + (by.rented || 0);
    return { total, occupied, vacant: total - occupied, byStatus: by };
  },

  async access(ctx, p) {
    if (!can(ctx, 'visitors.view')) return undefined;
    const v = await one(`SELECT count(*) FILTER (WHERE status = 'checked_in')::int AS inside,
        count(*) FILTER (WHERE checked_in_at IS NOT NULL AND ${day('checked_in_at')} = :today)::int AS "arrivedToday",
        count(*) FILTER (WHERE status IN ('preauthorized','expected') AND expected_arrival IS NOT NULL AND ${day('expected_arrival')} = :today)::int AS "expectedToday"
      FROM visits WHERE complex_id = :c AND deleted_at IS NULL`, p);
    const alerts = can(ctx, 'access.view') ? await one(`SELECT count(*)::int AS open, count(*) FILTER (WHERE severity IN ('high','critical'))::int AS critical
      FROM access_alerts WHERE complex_id = :c AND status IN ('open','acknowledged') AND deleted_at IS NULL`, p) : null;
    return { ...v, openAlerts: alerts?.open ?? null, criticalAlerts: alerts?.critical ?? null };
  },

  async pqrs(ctx, p) {
    if (!can(ctx, 'pqrs.assign', 'pqrs.respond')) return undefined;
    return one(`SELECT count(*) FILTER (WHERE status IN ${OPEN_PQRS})::int AS open,
        count(*) FILTER (WHERE status IN ${OPEN_PQRS} AND due_at < now())::int AS overdue,
        count(*) FILTER (WHERE status IN ${OPEN_PQRS} AND assigned_to_user_id IS NULL)::int AS unassigned,
        count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS "newThisWeek"
      FROM pqrs_requests WHERE complex_id = :c AND deleted_at IS NULL`, p);
  },

  async reservations(ctx, p) {
    if (!can(ctx, 'reservations.approve')) return undefined;
    return one(`SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending,
        count(*) FILTER (WHERE status IN ('approved','in_use') AND ${day('starts_at')} = :today)::int AS today
      FROM reservations WHERE complex_id = :c AND deleted_at IS NULL`, p);
  },

  async maintenance(ctx, p) {
    if (!can(ctx, 'work_orders.view', 'maintenance.view')) return undefined;
    const [wo, plans] = await Promise.all([
      can(ctx, 'work_orders.view') ? one(`SELECT count(*) FILTER (WHERE status IN ${OPEN_WO})::int AS open,
          count(*) FILTER (WHERE status IN ${OPEN_WO} AND priority IN ('urgent','emergency'))::int AS urgent,
          count(*) FILTER (WHERE status IN ${OPEN_WO} AND scheduled_end_at < now())::int AS late
        FROM work_orders WHERE complex_id = :c AND deleted_at IS NULL`, p) : null,
      can(ctx, 'maintenance.view') ? one(`SELECT count(*)::int AS due FROM maintenance_plans
          WHERE complex_id = :c AND deleted_at IS NULL AND is_active AND next_due_date <= :today::date + 7`, p) : null,
    ]);
    return { openOrders: wo?.open ?? null, urgentOrders: wo?.urgent ?? null, lateOrders: wo?.late ?? null, plansDueSoon: plans?.due ?? null };
  },

  async documents(ctx, p) {
    if (!can(ctx, 'documents.update', 'documents.create')) return undefined;
    return one(`SELECT count(*) FILTER (WHERE expires_at < :today)::int AS expired,
        count(*) FILTER (WHERE expires_at >= :today AND expires_at <= :today::date + COALESCE(reminder_days, 30))::int AS expiring
      FROM documents WHERE complex_id = :c AND deleted_at IS NULL AND status = 'active' AND expires_at IS NOT NULL`, p);
  },

  async hr(ctx, p) {
    if (!can(ctx, 'employees.view')) return undefined;
    return one(`SELECT
        (SELECT count(*)::int FROM employees WHERE complex_id = :c AND deleted_at IS NULL AND employment_status <> 'terminated') AS active,
        (SELECT count(*)::int FROM leave_requests WHERE complex_id = :c AND deleted_at IS NULL AND status = 'pending') AS "pendingLeaves",
        (SELECT count(DISTINCT employee_id)::int FROM leave_requests WHERE complex_id = :c AND deleted_at IS NULL AND status = 'approved'
           AND :today BETWEEN start_date AND end_date) AS "absentToday"`, p);
  },

  async assembly(ctx, p) {
    if (!can(ctx, 'assemblies.view') || !(await hasFeature(ctx, 'assemblies'))) return undefined;
    const next = await one(`SELECT id, title, status, modality, first_call_at AS "firstCallAt" FROM assemblies
      WHERE complex_id = :c AND deleted_at IS NULL AND status IN ('draft','convened','in_progress','postponed')
      ORDER BY (status = 'in_progress') DESC, first_call_at ASC NULLS LAST LIMIT 1`, p);
    return { next: next.id ? next : null };
  },

  async announcements(ctx) {
    if (!can(ctx, 'announcements.view')) return undefined;
    const { rows } = await announcements.list(ctx, { limit: 4, status: 'published' });
    return { latest: rows.map((a) => ({ id: a.id, title: a.title, priority: a.priority, publishedAt: a.publishedAt, isPinned: a.isPinned })) };
  },

  async activity(ctx, p) {
    if (!can(ctx, 'audit.view')) return undefined;
    const rows = await sel(`SELECT a.id, a.action, a.table_name AS "tableName", a.record_id AS "recordId", a.created_at AS "createdAt",
        NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), '') AS "userName"
      FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.complex_id = :c ORDER BY a.created_at DESC LIMIT 12`, p);
    return { latest: rows };
  },
};

// ------------------------------------------------------------------ bloques del portal (lo del usuario)

const portalBlocks = {
  async account(ctx, p, units) {
    if (!can(ctx, 'invoices.view') || !units.length) return undefined;
    const [r, next, credit] = await Promise.all([
      one(`SELECT COALESCE(sum(total_balance),0) AS total, COALESCE(sum(overdue_balance),0) AS overdue FROM v_unit_receivables WHERE complex_id = :c AND unit_id IN (:u)`, { ...p, u: units }),
      one(`SELECT i.id, i.invoice_number AS "invoiceNumber", i.due_date AS "dueDate", i.balance, un.code AS "unitCode" FROM invoices i JOIN units un ON un.id = i.unit_id
            WHERE i.complex_id = :c AND i.unit_id IN (:u) AND i.deleted_at IS NULL AND i.status IN ('issued','partially_paid','overdue') AND i.balance > 0
            ORDER BY i.due_date ASC LIMIT 1`, { ...p, u: units }),
      one(`SELECT COALESCE(sum(credit_balance),0) AS credit FROM v_unit_credit_balance WHERE unit_id IN (:u)`, { ...p, u: units }),
    ]);
    return { totalBalance: money(r.total), overdueBalance: money(r.overdue), creditBalance: money(credit.credit), nextInvoice: next.id ? next : null };
  },

  async reservations(ctx, p, units) {
    if (!can(ctx, 'reservations.view') || !units.length) return undefined;
    const rows = await sel(`SELECT r.id, r.status, r.starts_at AS "startsAt", r.ends_at AS "endsAt", ca.name AS "areaName" FROM reservations r
      JOIN common_areas ca ON ca.id = r.common_area_id
      WHERE r.complex_id = :c AND r.unit_id IN (:u) AND r.deleted_at IS NULL AND r.status IN ('pending','approved','in_use') AND r.ends_at >= now()
      ORDER BY r.starts_at LIMIT 3`, { ...p, u: units });
    return { upcoming: rows };
  },

  async visits(ctx, p, units) {
    if (!can(ctx, 'visitors.view') || !units.length) return undefined;
    return one(`SELECT count(*) FILTER (WHERE status = 'checked_in')::int AS inside,
        count(*) FILTER (WHERE status IN ('preauthorized','expected') AND (valid_until IS NULL OR valid_until >= now()))::int AS authorized
      FROM visits WHERE complex_id = :c AND unit_id IN (:u) AND deleted_at IS NULL`, { ...p, u: units });
  },

  async packages(ctx, p, units) {
    if (!can(ctx, 'packages.view') || !units.length) return undefined;
    return one(`SELECT count(*)::int AS waiting FROM packages WHERE complex_id = :c AND unit_id IN (:u) AND deleted_at IS NULL AND status IN ('received','notified')`, { ...p, u: units });
  },

  async pqrs(ctx, p) {
    if (!can(ctx, 'pqrs.view') || !ctx.personId) return undefined;
    return one(`SELECT count(*) FILTER (WHERE status IN ${OPEN_PQRS})::int AS open,
        count(*) FILTER (WHERE status = 'waiting_requester')::int AS "waitingMe"
      FROM pqrs_requests WHERE complex_id = :c AND requester_person_id = :pid AND deleted_at IS NULL`, { ...p, pid: ctx.personId });
  },

  async assembly(ctx, p) {
    if (!can(ctx, 'assemblies.view') || !(await hasFeature(ctx, 'assemblies'))) return undefined;
    const next = await one(`SELECT id, title, status, modality, first_call_at AS "firstCallAt" FROM assemblies
      WHERE complex_id = :c AND deleted_at IS NULL AND status IN ('convened','in_progress')
      ORDER BY (status = 'in_progress') DESC, first_call_at ASC NULLS LAST LIMIT 1`, p);
    return { next: next.id ? next : null };
  },

  announcements: (ctx) => adminBlocks.announcements(ctx),
};

/** Calcula los bloques en orden (comparten la transacción de la petición) y omite los no permitidos. */
async function run(blocks, ...args) {
  const out = {};
  for (const [key, fn] of Object.entries(blocks)) {
    const v = await fn(...args);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

async function admin(ctx) {
  const p = params(ctx);
  return { asOf: p.today, blocks: await run(adminBlocks, ctx, p) };
}

async function portal(ctx) {
  const p = params(ctx);
  // Las viviendas del usuario (como propietario u ocupante); el personal que entra al portal ve solo las suyas también.
  const ids = await ownUnitIds({ ...ctx, isPlatformAdmin: false, permissions: new Set() }, '__none__');
  const units = ids.filter((id) => id !== '00000000-0000-0000-0000-000000000000');
  return { asOf: p.today, unitCount: units.length, blocks: await run(portalBlocks, ctx, p, units) };
}

module.exports = { admin, portal };
