'use strict';
const express = require('express');
const { z } = require('zod');
const { QueryTypes } = require('sequelize');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok } = require('../../core/http');
const { localParts, addDays } = require('../../core/tz');
const { sequelize } = require('../../models');

const OPEN = `('draft','scheduled','assigned','in_progress','on_hold')`;
const sel = (sql, r) => sequelize.query(sql, { replacements: r, type: QueryTypes.SELECT });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const r = express.Router();

/** Indicadores: volumen, vencidas, MTTR, preventivo vs. correctivo, costos por categoría / equipo / mes. */
r.get('/stats', authorize('work_orders.assign'), validate({ query: z.object({ from: date.optional(), to: date.optional() }) }), route(async (req) => {
  const rep = { c: req.ctx.complexId, from: req.query.from ? `${req.query.from}T00:00:00Z` : '1970-01-01', to: req.query.to ? `${req.query.to}T23:59:59Z` : '9999-12-31' };
  const w = `w.complex_id = :c AND w.deleted_at IS NULL AND w.created_at BETWEEN :from AND :to`;
  const [[t], byStatus, byPriority, costByCategory, topAssets, monthly] = await Promise.all([
    sel(`SELECT count(*)::int AS total, count(*) FILTER (WHERE w.status IN ${OPEN})::int AS open, count(*) FILTER (WHERE w.status IN ('completed','verified'))::int AS done,
          count(*) FILTER (WHERE w.status IN ${OPEN} AND w.scheduled_end_at < now())::int AS overdue,
          count(*) FILTER (WHERE w.order_type = 'preventive')::int AS preventive, count(*) FILTER (WHERE w.order_type IN ('corrective','emergency'))::int AS corrective,
          round((avg(extract(epoch FROM w.completed_at - w.started_at) / 3600) FILTER (WHERE w.completed_at IS NOT NULL AND w.started_at IS NOT NULL))::numeric, 1) AS mttr_hours,
          COALESCE(sum(w.final_cost) FILTER (WHERE w.status IN ('completed','verified')), 0) AS total_cost, round(avg(w.satisfaction_rating)::numeric, 2) AS avg_rating
         FROM work_orders w WHERE ${w}`, rep),
    sel(`SELECT w.status, count(*)::int AS n FROM work_orders w WHERE ${w} GROUP BY 1 ORDER BY n DESC`, rep),
    sel(`SELECT w.priority, count(*)::int AS n FROM work_orders w WHERE ${w} GROUP BY 1 ORDER BY n DESC`, rep),
    sel(`SELECT COALESCE(c.name, 'Sin categoría') AS category, count(*)::int AS orders, COALESCE(sum(w.final_cost), 0) AS cost FROM work_orders w LEFT JOIN maintenance_categories c ON c.id = w.category_id
          WHERE ${w} AND w.status IN ('completed','verified') GROUP BY 1 ORDER BY cost DESC`, rep),
    sel(`SELECT a.code, a.name, count(*)::int AS orders, COALESCE(sum(w.final_cost), 0) AS cost FROM work_orders w JOIN assets a ON a.id = w.asset_id
          WHERE ${w} AND w.status IN ('completed','verified') GROUP BY 1, 2 ORDER BY cost DESC LIMIT 5`, rep),
    sel(`SELECT to_char(date_trunc('month', w.completed_at), 'YYYY-MM') AS month, count(*)::int AS orders, COALESCE(sum(w.final_cost), 0) AS cost FROM work_orders w
          WHERE ${w} AND w.completed_at IS NOT NULL GROUP BY 1 ORDER BY 1`, rep),
  ]);
  const num = (x) => (x === null ? null : Number(x));
  return ok({ total: t.total, open: t.open, done: t.done, overdue: t.overdue, preventive: t.preventive, corrective: t.corrective,
    preventivePct: t.preventive + t.corrective ? Math.round((t.preventive / (t.preventive + t.corrective)) * 1000) / 10 : null,
    mttrHours: num(t.mttr_hours), totalCost: t.total_cost, avgRating: num(t.avg_rating), byStatus, byPriority, costByCategory, topAssetsByCost: topAssets, monthlyCost: monthly });
}));

/** Alertas de hoy: planes vencidos o por vencer, garantías que expiran, equipos fuera de servicio y órdenes atrasadas. */
r.get('/alerts', authorize('maintenance.view'), validate({ query: z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }) }), route(async (req) => {
  const today = localParts(new Date(), req.ctx.timezone || 'America/Bogota').date, limit = addDays(today, req.query.days), rep = { c: req.ctx.complexId, today, limit };
  const [plansOverdue, plansDue, warranties, outOfService, overdue] = await Promise.all([
    sel(`SELECT p.id, p.title, p.next_due_date::text AS next_due_date, a.code AS asset_code FROM maintenance_plans p LEFT JOIN assets a ON a.id = p.asset_id
          WHERE p.complex_id = :c AND p.is_active AND p.deleted_at IS NULL AND p.next_due_date < :today ORDER BY p.next_due_date LIMIT 100`, rep),
    sel(`SELECT p.id, p.title, p.next_due_date::text AS next_due_date, a.code AS asset_code FROM maintenance_plans p LEFT JOIN assets a ON a.id = p.asset_id
          WHERE p.complex_id = :c AND p.is_active AND p.deleted_at IS NULL AND p.next_due_date BETWEEN :today AND :limit ORDER BY p.next_due_date LIMIT 100`, rep),
    sel(`SELECT id, code, name, warranty_until::text AS warranty_until FROM assets WHERE complex_id = :c AND deleted_at IS NULL AND warranty_until BETWEEN :today AND :limit ORDER BY warranty_until LIMIT 100`, rep),
    sel(`SELECT id, code, name FROM assets WHERE complex_id = :c AND deleted_at IS NULL AND status = 'out_of_service' ORDER BY code LIMIT 100`, rep),
    sel(`SELECT count(*)::int AS n FROM work_orders WHERE complex_id = :c AND deleted_at IS NULL AND status IN ${OPEN} AND scheduled_end_at < now()`, rep),
  ]);
  return ok({ today, days: req.query.days, plansOverdue, plansDue, warrantiesExpiring: warranties, assetsOutOfService: outOfService, workOrdersOverdue: overdue[0].n });
}));
module.exports = r;
