'use strict';
/**
 * Invitación de acceso: un token de un solo uso (vence en INVITE_DAYS días) para que el usuario cree su contraseña en
 * /reset-password?invite=1. Anula las invitaciones anteriores. `db` es la conexión de la transacción en curso (el usuario
 * puede haberse creado en ella): la de la API dentro de un conjunto, o la administrativa en la consola de la plataforma.
 */
const { appLink } = require('../../core/appLink');
const logger = require('../../config/logger');
const { sha256, randomToken } = require('../../core/crypto');
const { sendMail } = require('../../integrations/messaging/email.service');

const INVITE_DAYS = 7;

async function sendInvitation(user, placeName, { db, transaction } = {}) {
  const conn = db || require('../../config/database').sequelize;
  const opts = (replacements) => ({ replacements, ...(transaction !== undefined ? { transaction } : {}) });
  const token = randomToken(32);
  await conn.query(`UPDATE user_tokens SET used_at = now() WHERE user_id = :userId AND token_type = 'invitation' AND used_at IS NULL`, opts({ userId: user.id }));
  await conn.query(
    `INSERT INTO user_tokens (user_id, token_type, token_hash, expires_at) VALUES (:userId, 'invitation', :hash, now() + make_interval(days => :days))`,
    opts({ userId: user.id, hash: sha256(token), days: INVITE_DAYS }));
  const place = placeName || 'tu conjunto';
  return deliver({ to: user.email, subject: `Invitación a ${place}`,
    text: `Hola ${user.firstName}:

Te dieron acceso a ${place} en Habirah. Crea tu contraseña para entrar; el enlace vence en ${INVITE_DAYS} días.`,
    action: { label: 'Crear mi contraseña', url: appLink('/reset-password', { token, invite: 1 }) } });
}

/** El acceso ya quedó creado: si el correo falla no se deshace (se puede reenviar la invitación). Devuelve si salió. */
async function deliver(mail) {
  try {
    return (await sendMail(mail)).sent;
  } catch (err) {
    logger.error({ err: err.message, to: mail.to }, '[mail] no se pudo enviar la invitación');
    return false;
  }
}

/** Aviso a quien ya tiene cuenta: no necesita enlace, entra con su contraseña. */
const sendAccessNotice = (user, placeName) => deliver({ to: user.email, subject: `Acceso a ${placeName || 'un conjunto'}`,
  text: `Hola ${user.firstName}:

Ahora tienes acceso a ${placeName || 'un nuevo conjunto'} en Habirah. Entra con tu cuenta de siempre.`,
  action: { label: 'Entrar a Habirah', url: appLink('/login') } });

module.exports = { INVITE_DAYS, sendInvitation, sendAccessNotice };
