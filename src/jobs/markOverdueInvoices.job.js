'use strict';
const { adminExec } = require('../config/database');
/** Marca como vencidas las facturas emitidas con fecha de vencimiento pasada. */
module.exports = {
  name: 'markOverdueInvoices', everyMs: 60 * 60 * 1000,
  run: () => adminExec(`UPDATE invoices SET status = 'overdue' WHERE status IN ('issued','partially_paid') AND due_date < current_date AND deleted_at IS NULL`),
};
