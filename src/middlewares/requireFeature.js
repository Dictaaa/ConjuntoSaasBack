'use strict';
/** requireFeature('assemblies'): el plan contratado por la empresa debe incluir la funcionalidad. */
const { adminQuery } = require('../config/database');
const TtlCache = require('../core/cache');
const { Forbidden } = require('../core/errors');

const cache = new TtlCache(60_000);
module.exports = (featureKey) => async (req, _res, next) => {
  try {
    if (req.ctx.isPlatformAdmin) return next();
    const enabled = await cache.wrap(`${req.ctx.companyId}:${featureKey}`, async () => (await adminQuery(
      `SELECT pf.is_enabled FROM subscriptions s
         JOIN plan_features pf ON pf.plan_id = s.plan_id JOIN features f ON f.id = pf.feature_id
        WHERE s.company_id = :companyId AND s.deleted_at IS NULL AND s.status IN ('trialing','active','past_due')
          AND f.feature_key = :featureKey LIMIT 1`, { companyId: req.ctx.companyId, featureKey }))[0]?.is_enabled === true);
    if (!enabled) throw Forbidden(`Tu plan no incluye la funcionalidad "${featureKey}"`, 'FEATURE_NOT_IN_PLAN');
    next();
  } catch (e) { next(e); }
};
