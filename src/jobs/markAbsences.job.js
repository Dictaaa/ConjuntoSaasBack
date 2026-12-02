'use strict';
const { adminExec } = require('../config/database');
/**
 * Cada hora: un turno programado que ya terminó (+2 h de gracia) y sin marcación se registra como ausencia.
 * Si el empleado tenía una licencia aprobada ese día, queda "justificada" y el turno se cancela.
 */
const ENDED = `((es.work_date + CASE WHEN ws.end_time <= ws.start_time THEN 1 ELSE 0 END)::timestamp + ws.end_time) AT TIME ZONE c.timezone < now() - interval '2 hours'`;
module.exports = {
  name: 'markAbsences', everyMs: 60 * 60 * 1000,
  run: async () => {
    const base = `FROM employee_shifts es JOIN work_shifts ws ON ws.id = es.shift_id JOIN complexes c ON c.id = es.complex_id
                   WHERE es.status = 'scheduled' AND es.deleted_at IS NULL AND ${ENDED}
                     AND NOT EXISTS (SELECT 1 FROM attendance_records a WHERE a.employee_shift_id = es.id AND a.deleted_at IS NULL)`;
    await adminExec(`WITH pick AS (SELECT es.id, es.complex_id, es.employee_id, es.work_date,
                       EXISTS (SELECT 1 FROM leave_requests l WHERE l.employee_id = es.employee_id AND l.status = 'approved' AND l.deleted_at IS NULL AND es.work_date BETWEEN l.start_date AND l.end_date) AS on_leave ${base}),
                     ins AS (INSERT INTO attendance_records (complex_id, employee_id, employee_shift_id, work_date, status, notes)
                               SELECT complex_id, employee_id, id, work_date, CASE WHEN on_leave THEN 'justified_absence' ELSE 'absent' END::attendance_status, 'Generado automáticamente: sin marcación' FROM pick)
                     UPDATE employee_shifts s SET status = CASE WHEN pick.on_leave THEN 'cancelled' ELSE 'absent' END::shift_status FROM pick WHERE s.id = pick.id`);
  },
};
