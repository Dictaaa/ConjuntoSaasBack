'use strict';
const { ComplexPolicy } = require('../models');
/** Política configurable del conjunto (complex_policies). getPolicy(ctx, 'assemblies.max_proxies_per_person', null) */
async function getPolicy(ctx, key, fallback) {
  const p = await ComplexPolicy.findOne({ where: { complexId: ctx.complexId, policyKey: key } });
  return p ? p.value : fallback;
}
module.exports = { getPolicy };
