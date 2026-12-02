'use strict';
const { adminExec } = require('../config/database');
/** Diario: los compromisos de asamblea con fecha vencida y sin cerrar pasan a "overdue". */
module.exports = {
  name: 'markOverdueDecisions', everyMs: 6 * 60 * 60 * 1000,
  run: () => adminExec(`UPDATE assembly_decisions SET status = 'overdue' WHERE status IN ('pending','in_progress') AND due_date < (now() AT TIME ZONE 'America/Bogota')::date AND deleted_at IS NULL`),
};
