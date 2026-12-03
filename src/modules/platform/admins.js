'use strict';
/**
 * Administradores que la plataforma asigna: de una empresa (company_admin, membresía sin conjunto) o de un conjunto
 * (complex_admin). Si el correo no tiene cuenta se crea pendiente y recibe la invitación para crear su contraseña.
 */
const { adminSequelize } = require('../../config/database');
const { Conflict, NotFound } = require('../../core/errors');
const { clearPermissionCache } = require('../auth/permissions.service');
const { sendInvitation, sendAccessNotice } = require('../auth/invitation');
const { one, select, exec, insert } = require('./platform.db');

const LIVE = ['invited', 'active', 'suspended'];
const scopeOf = ({ companyId = null, complexId = null }) => ({ companyId, complexId });

/** Administradores vigentes de la empresa o del conjunto. */
const listAdmins = (scope) => select(
  `SELECT m.id, m.status, m.invited_at, m.created_at, u.id AS user_id, u.email, u.first_name, u.last_name, u.status AS user_status, r.code AS role_code, r.name AS role_name
     FROM memberships m JOIN users u ON u.id = m.user_id JOIN roles r ON r.id = m.role_id
    WHERE m.deleted_at IS NULL AND m.status IN ('invited','active','suspended') AND r.code IN ('company_admin','complex_admin') AND r.is_system
      AND m.company_id IS NOT DISTINCT FROM :companyId::uuid AND m.complex_id IS NOT DISTINCT FROM :complexId::uuid
    ORDER BY m.created_at`, scopeOf(scope));

async function inviteAdmin(t, byUserId, { email, firstName, lastName }, { roleCode, placeName, ...scope }) {
  const s = scopeOf(scope);
  const role = await one(`SELECT id FROM roles WHERE code = :roleCode AND is_system AND deleted_at IS NULL`, { roleCode }, t);
  if (!role) throw NotFound('Rol del sistema');
  let user = await one(`SELECT id, email, first_name, status, password_hash FROM users WHERE email = :email AND deleted_at IS NULL`, { email }, t);
  if (!user) {
    const id = await insert('users', { email, firstName, lastName: lastName || null, status: 'pending', createdBy: byUserId }, t);
    user = { id, email, firstName, status: 'pending', passwordHash: null };
  }
  const m = await one(`SELECT id, status FROM memberships WHERE user_id = :userId AND role_id = :roleId AND deleted_at IS NULL
      AND company_id IS NOT DISTINCT FROM :companyId::uuid AND complex_id IS NOT DISTINCT FROM :complexId::uuid`, { userId: user.id, roleId: role.id, ...s }, t);
  if (m && LIVE.includes(m.status)) throw Conflict('Ese usuario ya es administrador aquí', 'MEMBERSHIP_EXISTS');
  if (m) {
    await exec(`UPDATE memberships SET status = 'active', valid_from = now(), valid_until = NULL, invited_by = :by, invited_at = now(), updated_by = :by WHERE id = :id`,
      { id: m.id, by: byUserId }, t);
  } else {
    await insert('memberships', { userId: user.id, roleId: role.id, ...s, status: 'active', invitedBy: byUserId, invitedAt: new Date(), createdBy: byUserId }, t);
  }
  const invitationSent = user.status === 'pending' || !user.passwordHash;
  if (invitationSent) await sendInvitation(user, placeName, { db: adminSequelize, transaction: t });
  else await sendAccessNotice(user, placeName);
  clearPermissionCache();
  return { userId: user.id, invitationSent };
}

/** Quita el acceso de administrador (la membresía queda revocada en el historial). */
async function revokeAdmin(t, byUserId, membershipId, scope) {
  const s = scopeOf(scope);
  const m = await one(`SELECT m.id FROM memberships m JOIN roles r ON r.id = m.role_id WHERE m.id = :membershipId AND m.deleted_at IS NULL
      AND r.code IN ('company_admin','complex_admin') AND m.company_id IS NOT DISTINCT FROM :companyId::uuid AND m.complex_id IS NOT DISTINCT FROM :complexId::uuid`,
  { membershipId, ...s }, t);
  if (!m) throw NotFound('Administrador');
  await exec(`UPDATE memberships SET status = 'revoked', is_default = false, updated_by = :by WHERE id = :id`, { id: m.id, by: byUserId }, t);
  clearPermissionCache();
}

module.exports = { listAdmins, inviteAdmin, revokeAdmin };
