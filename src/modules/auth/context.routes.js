'use strict';
/**
 * GET /context — lo que el front necesita del conjunto activo (header X-Complex-Id), ya resuelto por el
 * middleware tenant: roles, permisos efectivos, suscripción y funcionalidades del plan. Solo lectura.
 * El front lo usa para armar el menú y ocultar acciones; la autorización real sigue siendo authorize().
 */
const express = require('express');
const { adminQuery } = require('../../config/database');
const TtlCache = require('../../core/cache');
const { ok, route } = require('../../core/http');

const subscription = require('../../core/subscription'); // mismo criterio que tenant y requireFeature
const cache = new TtlCache(60_000);

const planOf = (companyId) => cache.wrap(companyId, async () => {
  const sub = (await adminQuery(
    `SELECT s.status, s.trial_ends_at, s.current_period_end, s.cancel_at_period_end, p.id AS plan_id, p.code AS plan_code, p.name AS plan_name
       FROM subscriptions s JOIN plans p ON p.id = s.plan_id
      WHERE s.company_id = :companyId AND s.deleted_at IS NULL
      ORDER BY s.created_at DESC LIMIT 1`, { companyId }))[0] || null;
  const features = sub ? await adminQuery(
    `SELECT f.feature_key, pf.is_enabled, pf.limit_value
       FROM plan_features pf JOIN features f ON f.id = pf.feature_id
      WHERE pf.plan_id = :planId AND f.deleted_at IS NULL`, { planId: sub.plan_id }) : [];
  return { sub, features };
});

const r = express.Router();
r.get('/', route(async (req) => {
  const c = req.ctx;
  const { sub, features } = await planOf(c.companyId);
  const live = subscription.liveness(sub);
  const { isLive } = live;
  return ok({
    complexId: c.complexId,
    companyId: c.companyId,
    roles: c.roles,
    permissions: [...c.permissions].sort(),
    isPlatformAdmin: c.isPlatformAdmin,
    timezone: c.timezone || null,
    subscription: sub ? {
      status: sub.status, isLive, planCode: sub.plan_code, planName: sub.plan_name,
      trialEndsAt: sub.trial_ends_at, currentPeriodEnd: sub.current_period_end,
      serviceEndsAt: live.serviceEndsAt, inGrace: live.inGrace, daysLeft: live.daysLeft, graceDays: subscription.GRACE_DAYS,
    } : null,
    features: Object.fromEntries(features.map((f) => [f.feature_key, { enabled: isLive && f.is_enabled === true, limit: f.limit_value }])),
  });
}));

module.exports = r;
module.exports.clearContextCache = () => cache.clear();
