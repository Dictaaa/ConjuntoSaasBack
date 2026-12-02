'use strict';
const { adminExec } = require('../config/database');
/**
 * Cada 30 min:
 *  1) Escala los tickets abiertos con SLA vencido (status -> escalated; el trigger deja el historial) y avisa al responsable.
 *  2) Cierra los tickets resueltos tras N días sin respuesta del solicitante (política pqrs.auto_close_days, 7 por defecto).
 */
module.exports = {
  name: 'pqrsMaintenance', everyMs: 30 * 60 * 1000,
  run: async () => {
    await adminExec(`WITH esc AS (UPDATE pqrs_requests SET status = 'escalated'
                                   WHERE status IN ('new','in_review','in_progress') AND due_at < now() AND deleted_at IS NULL
                                   RETURNING id, complex_id, ticket_number, assigned_to_user_id)
                     INSERT INTO notifications (complex_id, user_id, notification_type, channel, status, delivered_at, title, body, entity_type, entity_id, dedupe_key)
                     SELECT complex_id, assigned_to_user_id, 'pqrs', 'in_app', 'delivered', now(), 'Ticket escalado por SLA vencido',
                            'El ticket ' || ticket_number || ' superó su tiempo de respuesta', 'pqrs_requests', id, 'pqrs:escalated:' || id
                       FROM esc WHERE assigned_to_user_id IS NOT NULL`);
    await adminExec(`UPDATE pqrs_requests r SET status = 'closed', closed_at = now()
                      WHERE r.status = 'resolved' AND r.deleted_at IS NULL
                        AND r.resolved_at < now() - make_interval(days => COALESCE((SELECT (p.value #>> '{}')::int FROM complex_policies p
                              WHERE p.complex_id = r.complex_id AND p.policy_key = 'pqrs.auto_close_days' AND p.deleted_at IS NULL), 7))`);
  },
};
