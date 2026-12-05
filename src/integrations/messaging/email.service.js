'use strict';
/**
 * Envío de correos con Resend (https://resend.com, API HTTP: sin dependencias nuevas).
 *   sendMail({ to, subject, text, action?: { label, url }, html? })
 * Con `action` el correo lleva un botón (ej. "Crear mi contraseña"); el enlace también va en el texto plano.
 * Sin RESEND_API_KEY no se envía: en desarrollo se registra completo en el log y en producción solo destinatario y
 * asunto (los enlaces llevan tokens de acceso y no deben quedar en los logs).
 */
const env = require('../../config/env');
const logger = require('../../config/logger');
const { AppError } = require('../../core/errors');

const RESEND_URL = 'https://api.resend.com/emails';
const TIMEOUT_MS = 10_000;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeUrl = (u) => (/^https?:\/\//i.test(String(u)) ? String(u) : '#');

/** Plantilla sencilla y compatible con clientes de correo (tablas y estilos en línea). */
function renderHtml({ subject, text, action }) {
  const body = String(text || '')
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 16px">${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  const button = action?.url
    ? `<p style="margin:24px 0"><a href="${esc(safeUrl(action.url))}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#5e7c5a;color:#ffffff;text-decoration:none;font-weight:600">${esc(action.label || 'Abrir')}</a></p>
       <p style="margin:0;color:#8a8577;font-size:12px">Si el botón no funciona, copia este enlace en el navegador:<br><span style="word-break:break-all">${esc(action.url)}</span></p>`
    : '';
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#f6f3ec;font-family:Arial,Helvetica,sans-serif;color:#1f1e19">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3ec;padding:24px 12px"><tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;padding:32px">
      <tr><td style="font-size:22px;font-weight:700;color:#5e7c5a;padding-bottom:20px">Habirah</td></tr>
      <tr><td style="font-size:15px;line-height:1.55">${body}${button}</td></tr>
    </table>
    <p style="color:#8a8577;font-size:12px;margin:16px 0 0">Este correo lo envía Habirah automáticamente; no es necesario responderlo.</p>
  </td></tr></table>
</body></html>`;
}

async function sendMail({ to, subject, text, html, action }) {
  const plain = action?.url && !String(text || '').includes(action.url) ? `${text}\n\n${action.label || 'Enlace'}: ${action.url}` : text;

  if (!env.RESEND_API_KEY) {
    if (env.NODE_ENV === 'production') logger.warn({ to, subject }, '[mail] RESEND_API_KEY no configurada: el correo NO se envió');
    else logger.info({ to, subject, text: plain }, '[mail:dev] no se envía (sin RESEND_API_KEY)');
    return { sent: false };
  }

  const res = await fetch(RESEND_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: Array.isArray(to) ? to : [to],
      subject,
      text: plain,
      html: html || renderHtml({ subject, text, action }),
      ...(env.MAIL_REPLY_TO ? { reply_to: env.MAIL_REPLY_TO } : {}),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    logger.error({ to, subject, status: res.status, error: data?.message || data?.name }, '[mail] Resend rechazó el correo');
    throw new AppError(502, 'MAIL_FAILED', 'No se pudo enviar el correo. Intenta de nuevo más tarde.');
  }
  logger.info({ to, subject, id: data.id }, '[mail] enviado');
  return { sent: true, id: data.id };
}

module.exports = { sendMail, renderHtml };
