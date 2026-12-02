'use strict';
/**
 * Despachador de notificaciones (email, WhatsApp, SMS, push). Los adaptadores por defecto solo registran en el log:
 * reemplázalos con setAdapters({ email, whatsapp, sms, push }) o editando este archivo.
 * Cada adaptador recibe { to | tokens, title, body, data } y devuelve { messageId }.
 *
 * - Reserva lotes con FOR UPDATE SKIP LOCKED (varias instancias pueden correr sin duplicar envíos).
 * - Reintentos con espera exponencial (2^intento minutos); al agotar los intentos queda "failed".
 * - Respeta horas de silencio del usuario (salvo emergencias) y preferencias desactivadas después de crear la notificación.
 */
const { QueryTypes } = require('sequelize');
const { adminSequelize } = require('../../config/database');
const logger = require('../../config/logger');
const { sendMail } = require('./email.service');
const { localParts, zonedToUtc, addDays, toMin } = require('../../core/tz');

const stub = (name) => async (m) => { logger.info({ channel: name, to: m.to || m.tokens, title: m.title }, `[${name}:stub]`); return { messageId: `${name}-${Date.now()}` }; };
const adapters = {
  email: async (m) => { await sendMail({ to: m.to, subject: m.title, text: m.body || '' }); return { messageId: `email-${Date.now()}` }; },
  whatsapp: stub('whatsapp'), sms: stub('sms'), push: stub('push'),
};
const setAdapters = (o) => Object.assign(adapters, o);
const q = (sql, replacements) => adminSequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction: null });
const exec = (sql, replacements) => adminSequelize.query(sql, { replacements, transaction: null });

function inQuiet(start, end, minutes) {
  if (!start || !end) return false;
  const a = toMin(start), b = toMin(end);
  return a === b ? false : a < b ? minutes >= a && minutes < b : minutes >= a || minutes < b;
}

async function processPending({ limit = 100, complexId = null, maxAttempts = 5 } = {}) {
  const [claimed] = await adminSequelize.query(
    `UPDATE notifications SET status = 'queued', attempts = attempts + 1
      WHERE id IN (SELECT id FROM notifications
                    WHERE channel <> 'in_app' AND scheduled_at <= now() AND attempts < :max AND deleted_at IS NULL
                      AND (status = 'pending' OR (status = 'queued' AND updated_at < now() - interval '10 minutes'))
                      AND (:cid::uuid IS NULL OR complex_id = :cid::uuid)
                    ORDER BY scheduled_at LIMIT :limit FOR UPDATE SKIP LOCKED)
      RETURNING id`, { replacements: { max: maxAttempts, limit, cid: complexId }, transaction: null });
  const res = { claimed: claimed.length, sent: 0, failed: 0, retried: 0, postponed: 0, cancelled: 0 };
  if (!claimed.length) return res;

  const rows = await q(
    `SELECT n.id, n.channel, n.notification_type, n.title, n.body, n.data, n.attempts, COALESCE(n.user_id, p.user_id) AS user_id,
            p.email AS person_email, p.whatsapp, p.mobile, u.email AS user_email, c.timezone,
            np.is_enabled, np.quiet_hours_start::text AS qs, np.quiet_hours_end::text AS qe
       FROM notifications n
       LEFT JOIN persons p ON p.id = n.person_id LEFT JOIN users u ON u.id = COALESCE(n.user_id, p.user_id) JOIN complexes c ON c.id = n.complex_id
       LEFT JOIN LATERAL (SELECT x.is_enabled, x.quiet_hours_start, x.quiet_hours_end FROM notification_preferences x
                           WHERE x.user_id = u.id AND x.notification_type = n.notification_type AND x.channel = n.channel AND (x.complex_id IS NULL OR x.complex_id = n.complex_id)
                           ORDER BY (x.complex_id IS NULL) LIMIT 1) np ON true
      WHERE n.id IN (:ids)`, { ids: claimed.map((r) => r.id) });

  for (const n of rows) {
    try {
      const emergency = n.notification_type === 'emergency';
      if (n.is_enabled === false && !emergency) { await exec(`UPDATE notifications SET status = 'cancelled', error_message = 'Canal desactivado por el usuario' WHERE id = :id`, { id: n.id }); res.cancelled++; continue; }
      const now = new Date(), lp = localParts(now, n.timezone || 'America/Bogota');
      if (!emergency && inQuiet(n.qs, n.qe, lp.minutes)) {
        const wrap = toMin(n.qs) > toMin(n.qe), endDate = wrap && lp.minutes >= toMin(n.qs) ? addDays(lp.date, 1) : lp.date;
        await exec(`UPDATE notifications SET status = 'pending', attempts = GREATEST(attempts - 1, 0), scheduled_at = :at WHERE id = :id`, { id: n.id, at: zonedToUtc(endDate, n.qe.slice(0, 5), n.timezone || 'America/Bogota') });
        res.postponed++; continue;
      }
      const msg = { title: n.title, body: n.body, data: n.data };
      if (n.channel === 'email') msg.to = n.person_email || n.user_email;
      else if (n.channel === 'sms') msg.to = n.mobile;
      else if (n.channel === 'whatsapp') msg.to = n.whatsapp || n.mobile;
      else if (n.channel === 'push') msg.tokens = (await q(`SELECT device_token FROM push_devices WHERE user_id = :u AND is_active`, { u: n.user_id })).map((d) => d.device_token);
      if (!(msg.to || (msg.tokens && msg.tokens.length))) { await exec(`UPDATE notifications SET status = 'failed', failed_at = now(), error_message = 'Sin destino de contacto' WHERE id = :id`, { id: n.id }); res.failed++; continue; }
      const r = await adapters[n.channel](msg);
      await exec(`UPDATE notifications SET status = 'sent', sent_at = now(), provider_message_id = :m, error_message = NULL WHERE id = :id`, { id: n.id, m: (r && r.messageId) || null });
      res.sent++;
    } catch (err) {
      const last = n.attempts >= maxAttempts;
      await exec(last ? `UPDATE notifications SET status = 'failed', failed_at = now(), error_message = :e WHERE id = :id`
                       : `UPDATE notifications SET status = 'pending', error_message = :e, scheduled_at = now() + make_interval(mins => power(2, :a)::int) WHERE id = :id`,
        { id: n.id, e: String(err.message).slice(0, 500), a: n.attempts });
      last ? res.failed++ : res.retried++;
    }
  }
  return res;
}
module.exports = { processPending, setAdapters, adapters };
