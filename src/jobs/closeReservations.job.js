'use strict';
const { adminExec } = require('../config/database');
/**
 * Cada 15 min:
 *  - Pendientes que ya empezaron sin aprobarse -> cancelled.
 *  - Aprobadas/en uso cuyo horario terminó (+1 h): completed, o no_show si el conjunto exige check-in
 *    (política reservations.require_check_in = true) y nadie ingresó.
 */
module.exports = {
  name: 'closeReservations', everyMs: 15 * 60 * 1000,
  run: async () => {
    await adminExec(`UPDATE reservations SET status = 'cancelled', cancelled_at = now(), cancellation_reason = 'Vencida sin aprobación'
                      WHERE status = 'pending' AND starts_at < now() AND deleted_at IS NULL`);
    await adminExec(`UPDATE reservations r SET status = (CASE WHEN r.checked_in_at IS NOT NULL OR NOT COALESCE((
                          SELECT (p.value #>> '{}')::boolean FROM complex_policies p WHERE p.complex_id = r.complex_id AND p.policy_key = 'reservations.require_check_in' AND p.deleted_at IS NULL), false)
                        THEN 'completed' ELSE 'no_show' END)::reservation_status
                      WHERE r.status IN ('approved','in_use') AND r.ends_at < now() - interval '1 hour' AND r.deleted_at IS NULL`);
  },
};
