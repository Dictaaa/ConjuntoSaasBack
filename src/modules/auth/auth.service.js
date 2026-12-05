'use strict';
const bcrypt = require('bcryptjs');
const logger = require('../../config/logger');
const { appLink } = require('../../core/appLink');
const { authenticator } = require('otplib');
const env = require('../../config/env');
const repo = require('./auth.repository');
const { signAccess } = require('./token.service');
const { encrypt, decrypt, sha256, randomToken } = require('../../core/crypto');
const { Unauthorized, Forbidden, Locked, BadRequest } = require('../../core/errors');
const { sendMail } = require('../../integrations/messaging/email.service');

const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);
authenticator.options = { window: 1 };

const publicUser = (u) => ({ id: u.id, email: u.email, firstName: u.first_name, lastName: u.last_name, phone: u.phone,
  avatarUrl: u.avatar_url, locale: u.locale, timezone: u.timezone, isPlatformAdmin: u.is_platform_admin, mfaEnabled: u.mfa_enabled,
  mustChangePassword: u.must_change_password });

async function issueTokens(user, meta) {
  const refreshToken = randomToken();
  const session = await repo.createSession({
    userId: user.id, tokenHash: sha256(refreshToken), ip: meta.ip, userAgent: meta.userAgent,
    expiresAt: new Date(Date.now() + env.REFRESH_TTL_DAYS * 86400_000),
  });
  return { accessToken: signAccess(user.id, session.id), refreshToken, tokenType: 'Bearer', expiresIn: env.JWT_ACCESS_TTL };
}

const memberships = async (userId) => (await repo.listMemberships(userId)).map((m) => ({
  membershipId: m.id, roleCode: m.role_code, roleName: m.role_name, scope: m.scope, isDefault: m.is_default,
  complex: m.complex_id ? { id: m.complex_id, name: m.complex_name, slug: m.complex_slug } : null,
  company: m.company_id ? { id: m.company_id, name: m.company_name } : null,
}));

async function login({ email, password, mfaCode }, meta) {
  const user = await repo.findUserByEmail(email);
  if (!user || !user.password_hash) { await bcrypt.compare(password, DUMMY_HASH); throw Unauthorized('Credenciales inválidas', 'INVALID_CREDENTIALS'); }
  if (user.locked_until && new Date(user.locked_until) > new Date()) throw Locked('Cuenta bloqueada temporalmente por intentos fallidos. Intenta más tarde.');
  if (user.status !== 'active') throw Forbidden(user.status === 'pending' ? 'Cuenta pendiente de activación' : 'Cuenta deshabilitada', 'ACCOUNT_INACTIVE');

  if (!(await bcrypt.compare(password, user.password_hash))) {
    await repo.registerFailure(user.id, MAX_ATTEMPTS, LOCK_MINUTES);
    throw Unauthorized('Credenciales inválidas', 'INVALID_CREDENTIALS');
  }
  if (user.mfa_enabled) {
    if (!mfaCode) throw Unauthorized('Se requiere código de verificación', 'MFA_REQUIRED');
    if (!authenticator.check(mfaCode, decrypt(user.mfa_secret))) {
      await repo.registerFailure(user.id, MAX_ATTEMPTS, LOCK_MINUTES);
      throw Unauthorized('Código de verificación inválido', 'INVALID_MFA_CODE');
    }
  }
  await repo.touchLoginOk(user.id, meta.ip);
  return { ...(await issueTokens(user, meta)), user: publicUser(user), memberships: await memberships(user.id) };
}

/** Margen para un refresh repetido casi a la vez (reintento de red, dos pestañas): se rechaza sin tratarlo como robo. */
const ROTATION_GRACE_MS = 30_000;

/**
 * Rotación: cada refresh invalida el token usado. Si se reutiliza uno ya revocado => robo probable => se revocan TODAS las
 * sesiones; salvo que se haya rotado hace menos de ROTATION_GRACE_MS (peticiones concurrentes del mismo cliente).
 */
async function refresh(refreshToken, meta) {
  const session = await repo.findSessionByHash(sha256(refreshToken));
  if (!session) throw Unauthorized('Refresh token inválido', 'INVALID_REFRESH_TOKEN');
  if (session.revoked_at) {
    if (Date.now() - new Date(session.revoked_at).getTime() < ROTATION_GRACE_MS) throw Unauthorized('El token ya se renovó', 'REFRESH_TOKEN_ROTATED');
    await repo.revokeAllSessions(session.user_id);
    throw Unauthorized('Sesión comprometida; inicia sesión nuevamente', 'REFRESH_TOKEN_REUSED');
  }
  if (new Date(session.expires_at) < new Date()) throw Unauthorized('Sesión expirada', 'SESSION_EXPIRED');
  const user = await repo.findUserById(session.user_id);
  if (!user || user.status !== 'active') throw Forbidden('Cuenta deshabilitada', 'ACCOUNT_INACTIVE');
  // Atómico: si otra petición la rotó entre la lectura y aquí, esta pierde sin castigar al usuario.
  if (!(await repo.revokeSession(session.id))) throw Unauthorized('El token ya se renovó', 'REFRESH_TOKEN_ROTATED');
  return issueTokens(user, meta);
}

async function logout(refreshToken) {
  const s = await repo.findSessionByHash(sha256(refreshToken));
  if (s) await repo.revokeSession(s.id);
}

async function me(userId) {
  const user = await repo.findUserById(userId);
  return { user: publicUser(user), memberships: await memberships(userId) };
}

async function changePassword(userId, sessionId, { currentPassword, newPassword }) {
  const user = await repo.findUserById(userId);
  if (!(await bcrypt.compare(currentPassword, user.password_hash))) throw Unauthorized('Contraseña actual incorrecta', 'INVALID_CREDENTIALS');
  await repo.setPassword(userId, await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS));
  await repo.revokeAllSessions(userId, sessionId); // cierra las demás sesiones
}

async function forgotPassword(email) {
  const user = await repo.findUserByEmail(email);
  if (!user || user.status === 'disabled') return; // misma respuesta siempre: no revela si el correo existe
  const token = randomToken(32);
  await repo.saveToken({ userId: user.id, type: 'password_reset', tokenHash: sha256(token), minutes: 60 });
  // Si el correo falla se registra y se responde igual: un error aquí revelaría que el correo existe.
  await sendMail({ to: user.email, subject: 'Restablecer contraseña',
    text: `Hola ${user.first_name || user.firstName || ''}:

Recibimos una solicitud para restablecer tu contraseña de Habirah. El enlace vence en 1 hora. Si no fuiste tú, ignora este correo.`,
    action: { label: 'Restablecer contraseña', url: appLink('/reset-password', { token }) } })
    .catch((err) => logger.error({ err: err.message, userId: user.id }, '[mail] no se pudo enviar el correo de recuperación'));
}

/** Sirve para restablecer la contraseña y para aceptar una invitación: en ambos casos el correo queda comprobado y la cuenta pendiente se activa. */
async function resetPassword({ token, newPassword }) {
  const tokenHash = sha256(token);
  const row = (await repo.consumeToken({ type: 'password_reset', tokenHash })) || (await repo.consumeToken({ type: 'invitation', tokenHash }));
  if (!row) throw BadRequest('Token inválido o vencido');
  await repo.setPassword(row.user_id, await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS));
  await repo.activateInvitedUser(row.user_id);
  await repo.revokeAllSessions(row.user_id);
}

async function mfaSetup(userId) {
  const user = await repo.findUserById(userId);
  if (user.mfa_enabled) throw BadRequest('MFA ya está activo');
  const secret = authenticator.generateSecret();
  await repo.setMfaSecret(userId, encrypt(secret));
  return { secret, otpauthUrl: authenticator.keyuri(user.email, 'Conjuntos SaaS', secret) }; // el front genera el QR
}
async function mfaEnable(userId, code) {
  const user = await repo.findUserById(userId);
  if (!user.mfa_secret) throw BadRequest('Primero inicia la configuración de MFA');
  if (!authenticator.check(code, decrypt(user.mfa_secret))) throw BadRequest('Código inválido');
  await repo.setMfaEnabled(userId, true);
}
async function mfaDisable(userId, { password, code }) {
  const user = await repo.findUserById(userId);
  if (!user.mfa_enabled) throw BadRequest('MFA no está activo');
  if (!(await bcrypt.compare(password, user.password_hash))) throw Unauthorized('Contraseña incorrecta', 'INVALID_CREDENTIALS');
  if (!authenticator.check(code, decrypt(user.mfa_secret))) throw BadRequest('Código inválido');
  await repo.setMfaEnabled(userId, false);
}

module.exports = { login, refresh, logout, me, changePassword, forgotPassword, resetPassword, mfaSetup, mfaEnable, mfaDisable };
