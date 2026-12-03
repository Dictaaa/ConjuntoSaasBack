'use strict';
const { adminQuery } = require('../config/database');
const { liveSql } = require('../core/subscription');
const { runInTenant } = require('../core/transaction');
const logger = require('../config/logger');
const interest = require('../modules/finance/interest.service');

/** Liquida mora de UN conjunto dentro de su propia transacción (con RLS). */
const runForComplex = (c, opts = {}) => runInTenant({ complexId: c.id, companyId: c.company_id, userId: null },
  () => interest.calculate({ complexId: c.id, timezone: c.timezone }, { dryRun: false, ...opts }));

/** Diario: recorre los conjuntos activos con mora habilitada y suscripción vigente. */
async function run() {
  const complexes = await adminQuery(
    `SELECT c.id, c.company_id, c.timezone FROM complexes c
       JOIN billing_settings b ON b.complex_id = c.id AND b.deleted_at IS NULL AND b.interest_enabled
      WHERE c.deleted_at IS NULL AND c.status = 'active'
        AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.company_id = c.company_id AND s.deleted_at IS NULL AND ${liveSql('s')})`);
  for (const c of complexes) {
    try {
      const r = await runForComplex(c);
      logger.info({ complexId: c.id, invoices: r.invoicesCreated.length, total: r.totalInterest, warnings: r.warnings.length }, 'late interest ok');
    } catch (err) { logger.error({ err, complexId: c.id }, 'late interest failed'); } // un conjunto con error no detiene a los demás
  }
}
module.exports = { name: 'calculateLateInterest', everyMs: 24 * 60 * 60 * 1000, run, runForComplex };
