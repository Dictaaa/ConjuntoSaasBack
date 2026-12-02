'use strict';
const { adminExec } = require('../config/database');
/** Cada 10 min: las visitas pendientes cuya vigencia terminó pasan a "expired" (el QR deja de servir). */
module.exports = {
  name: 'expireVisits', everyMs: 10 * 60 * 1000,
  run: () => adminExec(`UPDATE visits SET status = 'expired' WHERE status IN ('preauthorized','expected') AND valid_until < now() AND deleted_at IS NULL`),
};
