'use strict';
/**
 * Suscripciones de las empresas. Una sola vigente por empresa (trialing, active o past_due: índice ux_subscriptions_one_live);
 * el middleware tenant toma la más reciente para permitir o bloquear escrituras.
 *
 * Ciclo:  trialing ─activar→ active ─mora→ past_due ─activar→ active
 *         cualquiera vigente ─suspender→ suspended ─activar→ active
 *         vigente ─cancelar→ canceled  (o "al final del periodo": cancel_at_period_end)
 *         cambiar de plan = cancela la actual y abre otra (queda el historial)
 */
const { BadRequest, Conflict, NotFound } = require('../../core/errors');
const db = require('./platform.db');
const { LIVE_SUBSCRIPTION } = require('./platform.schemas');

const CYCLE_MONTHS = { monthly: 1, quarterly: 3, semiannual: 6, annual: 12 };
/** Valor mensual (MRR) de una suscripción en SQL, con su descuento. */
const MONTHLY_SQL = (a = 's') => `(${a}.price * (1 - ${a}.discount_pct / 100) / CASE ${a}.billing_cycle WHEN 'quarterly' THEN 3 WHEN 'semiannual' THEN 6 WHEN 'annual' THEN 12 ELSE 1 END)`;

/** Precio del plan para un ciclo: anual con su precio propio si lo tiene; los demás, meses × mensual. */
function planPrice(plan, cycle) {
  const monthly = Number(plan.priceMonthly) || 0;
  if (cycle === 'annual' && plan.priceAnnual !== null && plan.priceAnnual !== undefined) return Number(plan.priceAnnual);
  return monthly * CYCLE_MONTHS[cycle];
}

const addMonths = (date, months) => {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
};
const addDays = (date, days) => new Date(new Date(date).getTime() + days * 86_400_000);

const SELECT = `SELECT s.*, ${MONTHLY_SQL()} AS monthly_value, p.code AS plan_code, p.name AS plan_name,
    mc.legal_name AS company_legal_name, mc.trade_name AS company_trade_name, mc.status AS company_status
  FROM subscriptions s JOIN plans p ON p.id = s.plan_id JOIN management_companies mc ON mc.id = s.company_id`;

/** Fila → respuesta: empresa y plan anidados. */
const shape = ({ planCode, planName, companyLegalName, companyTradeName, companyStatus, ...s }) => ({
  ...s, isLive: LIVE_SUBSCRIPTION.includes(s.status),
  plan: { id: s.planId, code: planCode, name: planName },
  company: { id: s.companyId, legalName: companyLegalName, tradeName: companyTradeName, displayName: companyTradeName || companyLegalName, status: companyStatus },
});

async function find(id, t = null) {
  const s = await db.one(`${SELECT} WHERE s.id = :id AND s.deleted_at IS NULL`, { id }, t);
  if (!s) throw NotFound('Suscripción');
  return shape(s);
}

const listForCompany = async (companyId) =>
  (await db.select(`${SELECT} WHERE s.company_id = :companyId AND s.deleted_at IS NULL ORDER BY s.created_at DESC`, { companyId })).map(shape);

async function findPlan(planId, t) {
  const p = await db.one(`SELECT * FROM plans WHERE id = :planId AND deleted_at IS NULL`, { planId }, t);
  if (!p) throw NotFound('Plan');
  return p;
}

/** Abre una suscripción (la empresa no debe tener otra vigente). Prueba: vence a los trial_days del plan. */
async function open(t, by, dto) {
  const plan = await findPlan(dto.planId, t);
  if (!plan.isActive) throw BadRequest('El plan está inactivo');
  const company = await db.one(`SELECT id FROM management_companies WHERE id = :id AND deleted_at IS NULL`, { id: dto.companyId }, t);
  if (!company) throw NotFound('Empresa');
  const live = await db.one(`SELECT id FROM subscriptions WHERE company_id = :c AND deleted_at IS NULL AND status IN (:live)`, { c: dto.companyId, live: LIVE_SUBSCRIPTION }, t);
  if (live) throw Conflict('La empresa ya tiene una suscripción vigente: cámbiale el plan o cancélala primero', 'SUBSCRIPTION_LIVE');

  const cycle = dto.billingCycle || 'monthly';
  const status = dto.status || 'trialing';
  const now = new Date();
  const trialEndsAt = status === 'trialing' ? (dto.trialEndsAt ? new Date(dto.trialEndsAt) : addDays(now, plan.trialDays || 14)) : null;
  const periodEnd = status === 'trialing' ? trialEndsAt : addMonths(now, CYCLE_MONTHS[cycle]);
  return db.insert('subscriptions', {
    companyId: dto.companyId, planId: plan.id, status, billingCycle: cycle,
    startedAt: dto.startedAt || now.toISOString().slice(0, 10), trialEndsAt, currentPeriodStart: now, currentPeriodEnd: periodEnd,
    price: dto.price ?? planPrice(plan, cycle), discountPct: dto.discountPct ?? 0, currency: plan.currency,
    autoRenew: dto.autoRenew ?? true, createdBy: by,
  }, t);
}

/**
 * Transiciones de estado (configuración): de qué estados sale y qué hace. `apply` devuelve los campos a guardar.
 * La validación de motivos la hacen las rutas.
 */
const TRANSITIONS = {
  activate: {
    from: ['trialing', 'past_due', 'suspended'], label: 'activar',
    apply: (s, now) => {
      const expired = !s.currentPeriodEnd || new Date(s.currentPeriodEnd) <= now || s.status === 'trialing';
      return { status: 'active', trialEndsAt: s.status === 'trialing' ? now : s.trialEndsAt, cancelAtPeriodEnd: false,
        ...(expired ? { currentPeriodStart: now, currentPeriodEnd: addMonths(now, CYCLE_MONTHS[s.billingCycle]) } : {}) };
    },
  },
  'past-due': { from: ['active'], label: 'marcar en mora', apply: () => ({ status: 'past_due' }) },
  suspend: { from: ['trialing', 'active', 'past_due'], label: 'suspender', apply: () => ({ status: 'suspended' }) },
  cancel: {
    from: ['trialing', 'active', 'past_due', 'suspended'], label: 'cancelar',
    apply: (s, now, b) => (b.atPeriodEnd && s.status === 'active'
      ? { cancelAtPeriodEnd: true, cancelReason: b.reason }
      : { status: 'canceled', canceledAt: now, cancelReason: b.reason, autoRenew: false }),
  },
  renew: {
    from: ['active', 'past_due'], label: 'renovar',
    apply: (s, now) => {
      const start = s.currentPeriodEnd && new Date(s.currentPeriodEnd) > now ? new Date(s.currentPeriodEnd) : now;
      return { status: 'active', currentPeriodStart: start, currentPeriodEnd: addMonths(start, CYCLE_MONTHS[s.billingCycle]), cancelAtPeriodEnd: false };
    },
  },
};

async function transition(by, id, action, body = {}) {
  const tr = TRANSITIONS[action];
  await db.tx(by, async (t) => {
    const s = await find(id, t);
    if (!tr.from.includes(s.status)) throw Conflict(`No se puede ${tr.label} una suscripción en estado ${s.status}`, 'INVALID_STATUS');
    await db.update('subscriptions', id, { ...tr.apply(s, new Date(), body), updatedBy: by }, t);
  });
  db.clearTenantCaches();
  return find(id);
}

/** Cambio de plan: la vigente se cancela ("Cambio de plan") y se abre otra activa (o en prueba si lo estaba). */
async function changePlan(by, id, dto) {
  const newId = await db.tx(by, async (t) => {
    const s = await find(id, t);
    if (!s.isLive) throw Conflict('Solo se cambia el plan de una suscripción vigente', 'INVALID_STATUS');
    if (dto.planId === s.planId && (dto.billingCycle || s.billingCycle) === s.billingCycle) throw BadRequest('Escoge otro plan o ciclo de facturación');
    await db.update('subscriptions', id, { status: 'canceled', canceledAt: new Date(), cancelReason: 'Cambio de plan', autoRenew: false, updatedBy: by }, t);
    return open(t, by, { companyId: s.companyId, planId: dto.planId, billingCycle: dto.billingCycle || s.billingCycle,
      status: s.status === 'trialing' ? 'trialing' : 'active', trialEndsAt: s.status === 'trialing' ? s.trialEndsAt : undefined,
      price: dto.price ?? undefined, discountPct: dto.discountPct ?? s.discountPct, autoRenew: s.autoRenew });
  });
  db.clearTenantCaches();
  return find(newId);
}

module.exports = { CYCLE_MONTHS, MONTHLY_SQL, SELECT, TRANSITIONS, planPrice, addMonths, shape, find, findPlan, listForCompany, open, transition, changePlan };
