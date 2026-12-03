'use strict';
/**
 * GET /platform/dashboard — resumen de la plataforma con la misma forma que los tableros de los conjuntos
 * ({ asOf, blocks }) para reutilizar el componente del front. Suscripción "actual" = la más reciente de cada empresa.
 */
const express = require('express');
const { route, ok } = require('../../core/http');
const db = require('./platform.db');
const { MONTHLY_SQL } = require('./subscriptions.service');
const { liveSql, serviceEndSql } = require('../../core/subscription');

const CURRENT = `WITH cur AS (
  SELECT DISTINCT ON (s.company_id) s.*, mc.legal_name, mc.trade_name FROM subscriptions s
    JOIN management_companies mc ON mc.id = s.company_id AND mc.deleted_at IS NULL
   WHERE s.deleted_at IS NULL ORDER BY s.company_id, s.created_at DESC)`;
const byStatus = (rows) => Object.fromEntries(rows.map((x) => [x.status, x.n]));
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

const r = express.Router();
r.get('/', route(async () => {
  const [companies, complexes, [units], [users], subs, [revenue], byPlan, attention, recent] = await Promise.all([
    db.select(`SELECT status, count(*)::int AS n FROM management_companies WHERE deleted_at IS NULL GROUP BY status`),
    db.select(`SELECT status, count(*)::int AS n FROM complexes WHERE deleted_at IS NULL GROUP BY status`),
    db.select(`SELECT count(*)::int AS n FROM units u JOIN complexes c ON c.id = u.complex_id AND c.deleted_at IS NULL WHERE u.deleted_at IS NULL`),
    db.select(`SELECT count(*) FILTER (WHERE status = 'active')::int AS active, count(*) FILTER (WHERE status = 'pending')::int AS pending,
        count(*) FILTER (WHERE is_platform_admin AND status = 'active')::int AS admins,
        count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS new_last30 FROM users WHERE deleted_at IS NULL`),
    db.select(`${CURRENT} SELECT status, count(*)::int AS n FROM cur s GROUP BY status`),
    db.select(`${CURRENT} SELECT COALESCE(sum(${MONTHLY_SQL()}) FILTER (WHERE s.status IN ('active','past_due')), 0) AS mrr,
        COALESCE(sum(${MONTHLY_SQL()}) FILTER (WHERE s.status = 'past_due'), 0) AS at_risk,
        count(*) FILTER (WHERE s.status = 'active' AND s.current_period_end >= now() AND s.current_period_end < now() + interval '7 days')::int AS renewing_soon,
        count(*) FILTER (WHERE s.status IN ('active','past_due') AND s.current_period_end < now() AND ${liveSql('s')})::int AS in_grace,
        count(*) FILTER (WHERE s.status IN ('trialing','active','past_due') AND NOT ${liveSql('s')})::int AS without_service FROM cur s`),
    db.select(`${CURRENT} SELECT p.name AS plan, count(*)::int AS n, COALESCE(sum(${MONTHLY_SQL()}), 0) AS mrr FROM cur s JOIN plans p ON p.id = s.plan_id
        WHERE s.status IN ('trialing','active','past_due') GROUP BY p.name, p.sort_order ORDER BY p.sort_order`),
    // Pruebas por vencer, en mora, en días de gracia o ya sin servicio por fechas (siguen con estado vigente)
    db.select(`${CURRENT} SELECT s.id, s.status, s.trial_ends_at, s.current_period_end, ${serviceEndSql('s')} AS service_ends_at, ${liveSql('s')} AS live,
        COALESCE(s.trade_name, s.legal_name) AS company FROM cur s
        WHERE s.status IN ('trialing','active','past_due') AND ((s.status = 'trialing' AND s.trial_ends_at < now() + interval '7 days')
           OR s.status = 'past_due' OR s.current_period_end < now())
        ORDER BY ${liveSql('s')} ASC, ${serviceEndSql('s')} ASC NULLS LAST LIMIT 10`),
    db.select(`SELECT c.id, c.name, c.status, c.created_at, COALESCE(mc.trade_name, mc.legal_name) AS company
        FROM complexes c JOIN management_companies mc ON mc.id = c.company_id WHERE c.deleted_at IS NULL ORDER BY c.created_at DESC LIMIT 5`),
  ]);
  const co = byStatus(companies), cx = byStatus(complexes), su = byStatus(subs);
  return ok({
    asOf: new Date().toISOString(),
    blocks: {
      tenants: { companies: sum(co), companiesActive: co.active || 0, companiesOnboarding: co.onboarding || 0,
        complexes: sum(cx), complexesActive: cx.active || 0, complexesOnboarding: cx.onboarding || 0, units: units.n },
      revenue: { mrr: Number(revenue.mrr), arr: Number(revenue.mrr) * 12, atRisk: Number(revenue.atRisk), byPlan },
      subscriptions: { active: su.active || 0, trialing: su.trialing || 0, pastDue: su.past_due || 0, suspended: su.suspended || 0,
        canceled: (su.canceled || 0) + (su.expired || 0), renewingSoon: revenue.renewingSoon, inGrace: revenue.inGrace, withoutService: revenue.withoutService },
      attention: { items: attention },
      recent: { items: recent },
      users,
    },
  });
}));

module.exports = r;
