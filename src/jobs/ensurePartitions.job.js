'use strict';
const { adminExec } = require('../config/database');
/** Mantiene particiones mensuales de audit_logs y access_events (12 meses hacia adelante). */
module.exports = {
  name: 'ensurePartitions', everyMs: 24 * 60 * 60 * 1000,
  run: async () => { await adminExec(`SELECT app.ensure_monthly_partitions('audit_logs')`); await adminExec(`SELECT app.ensure_monthly_partitions('access_events')`); },
};
