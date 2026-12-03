'use strict';
/** requireFeature('assemblies'): el plan contratado por la empresa debe incluir la funcionalidad. */
const { adminQuery } = require('../config/database');
const TtlCache = require('../core/cache');
const { Forbidden } = require('../core/errors');
const { liveSql } = require('../core/subscription');

const cache = new TtlCache(60_000);
/** El plan de la empresa del contexto incluye la funcionalidad (el superadministrador, siempre). */
async function hasFeature(ctx, featureKey) {
  if (ctx.isPlatformAdmin) return true;
  return cache.wrap(`${ctx.companyId}:${featureKey}`, async () => (await adminQuery(
    `SELECT pf.is_enabled FROM subscriptions s
       JOIN plan_features pf ON pf.plan_id = s.plan_id JOIN features f ON f.id = pf.feature_id
      WHERE s.company_id = :companyId AND s.deleted_at IS NULL AND ${liveSql('s')}
        AND f.feature_key = :featureKey LIMIT 1`, { companyId: ctx.companyId, featureKey }))[0]?.is_enabled === true);
}

module.exports = (featureKey) => async (req, _res, next) => {
  try {
    if (!(await hasFeature(req.ctx, featureKey))) throw Forbidden(`Tu plan no incluye la funcionalidad "${featureKey}"`, 'FEATURE_NOT_IN_PLAN');
    next();
  } catch (e) { next(e); }
};
module.exports.hasFeature = hasFeature;
module.exports.clearFeatureCache = () => cache.clear();
