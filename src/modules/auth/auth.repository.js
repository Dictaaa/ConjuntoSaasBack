'use strict';
/** Acceso a datos del módulo auth: SQL directo con la conexión administrativa (sin RLS). */
const { adminQuery, adminExec } = require('../../config/database');

const findUserByEmail = async (email) =>
  (await adminQuery(`SELECT * FROM users WHERE lower(email::text) = lower(:email) AND deleted_at IS NULL LIMIT 1`, { email }))[0];

const findUserById = async (id) =>
  (await adminQuery(`SELECT * FROM users WHERE id = :id AND deleted_at IS NULL`, { id }))[0];

const touchLoginOk = (id, ip) => adminExec(
  `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = now(), last_login_ip = :ip::inet WHERE id = :id`,
  { id, ip: ip || null });

const registerFailure = async (id, maxAttempts, lockMinutes) => adminExec(
  `UPDATE users SET failed_login_attempts = failed_login_attempts + 1,
          locked_until = CASE WHEN failed_login_attempts + 1 >= :max THEN now() + make_interval(mins => :mins) ELSE locked_until END
    WHERE id = :id`, { id, max: maxAttempts, mins: lockMinutes });

const createSession = async ({ userId, tokenHash, ip, userAgent, expiresAt }) =>
  (await adminExec(
    `INSERT INTO user_sessions (user_id, refresh_token_hash, ip_address, user_agent, expires_at, last_used_at)
     VALUES (:userId, :tokenHash, :ip::inet, :userAgent, :expiresAt, now()) RETURNING id`,
    { userId, tokenHash, ip: ip || null, userAgent: (userAgent || '').slice(0, 500), expiresAt }))[0];

const findSessionByHash = async (hash) =>
  (await adminQuery(`SELECT * FROM user_sessions WHERE refresh_token_hash = :hash`, { hash }))[0];

/** Revoca la sesión. Devuelve true solo a quien la revocó (dos refresh simultáneos: gana uno). */
const revokeSession = async (id) =>
  (await adminExec(`UPDATE user_sessions SET revoked_at = now() WHERE id = :id AND revoked_at IS NULL RETURNING id`, { id })).length > 0;
const revokeAllSessions = (userId, exceptId = null) => adminExec(
  `UPDATE user_sessions SET revoked_at = now() WHERE user_id = :userId AND revoked_at IS NULL AND (:exceptId::uuid IS NULL OR id <> :exceptId::uuid)`,
  { userId, exceptId });

const isSessionActive = async (sid, userId) =>
  (await adminQuery(
    `SELECT s.id FROM user_sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = :sid AND s.user_id = :userId AND s.revoked_at IS NULL AND s.expires_at > now()
        AND u.status = 'active' AND u.deleted_at IS NULL`, { sid, userId })).length > 0;

const listMemberships = (userId) => adminQuery(
  `SELECT m.id, m.is_default, r.code AS role_code, r.name AS role_name, r.scope,
          c.id AS complex_id, c.name AS complex_name, c.slug AS complex_slug,
          COALESCE(m.company_id, c.company_id) AS company_id, mc.trade_name AS company_name
     FROM memberships m
     JOIN roles r ON r.id = m.role_id
     LEFT JOIN complexes c ON c.id = m.complex_id AND c.deleted_at IS NULL
     LEFT JOIN management_companies mc ON mc.id = COALESCE(m.company_id, c.company_id)
    WHERE m.user_id = :userId AND m.deleted_at IS NULL AND m.status = 'active'
      AND (m.valid_until IS NULL OR m.valid_until > now())
    ORDER BY m.is_default DESC, c.name`, { userId });

const saveToken = ({ userId, type, tokenHash, minutes }) => adminExec(
  `INSERT INTO user_tokens (user_id, token_type, token_hash, expires_at) VALUES (:userId, :type::token_type, :tokenHash, now() + make_interval(mins => :minutes))`,
  { userId, type, tokenHash, minutes });
const consumeToken = async ({ type, tokenHash }) => (await adminExec(
  `UPDATE user_tokens SET used_at = now() WHERE token_type = :type::token_type AND token_hash = :tokenHash AND used_at IS NULL AND expires_at > now() RETURNING user_id`,
  { type, tokenHash }))[0];

const setPassword = (id, hash) => adminExec(
  `UPDATE users SET password_hash = :hash, password_changed_at = now(), must_change_password = false, failed_login_attempts = 0, locked_until = NULL WHERE id = :id`, { id, hash });
/** Cuenta invitada que ya creó su contraseña: queda activa y sus membresías, aceptadas. */
const activateInvitedUser = async (id) => {
  await adminExec(`UPDATE users SET status = 'active', email_verified_at = COALESCE(email_verified_at, now()) WHERE id = :id AND status = 'pending'`, { id });
  await adminExec(`UPDATE memberships SET accepted_at = now() WHERE user_id = :id AND accepted_at IS NULL AND invited_at IS NOT NULL AND deleted_at IS NULL`, { id });
};
const setMfaSecret = (id, enc) => adminExec(`UPDATE users SET mfa_secret = :enc, mfa_enabled = false WHERE id = :id`, { id, enc });
const setMfaEnabled = (id, enabled) => adminExec(
  `UPDATE users SET mfa_enabled = :enabled, mfa_secret = CASE WHEN :enabled THEN mfa_secret ELSE NULL END WHERE id = :id`, { id, enabled });

module.exports = { findUserByEmail, findUserById, touchLoginOk, registerFailure, createSession, findSessionByHash, revokeSession,
  revokeAllSessions, isSessionActive, listMemberships, saveToken, consumeToken, setPassword, activateInvitedUser, setMfaSecret, setMfaEnabled };
