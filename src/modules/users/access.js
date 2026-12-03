'use strict';
/**
 * Reglas compartidas de usuarios, roles y permisos del conjunto.
 *
 * Anti-escalamiento: nadie concede (por rol o por excepción) un permiso que él mismo no tiene, ni toca la membresía de alguien
 * con más permisos que él. El superadministrador de la plataforma no tiene ese límite.
 * Las tablas users, memberships, roles y role_permissions no aíslan por conjunto con RLS de la misma forma que el resto:
 * aquí SIEMPRE se filtra a mano por el conjunto activo.
 */
const { Op } = require('sequelize');
const { Permission, Role, RolePermission } = require('../../models');
const { Forbidden, NotFound } = require('../../core/errors');

/** Módulos que no se administran desde un conjunto. */
const HIDDEN_MODULES = ['platform', 'companies', 'complexes'];

/** Roles que el conjunto puede ver y asignar: los del sistema de alcance conjunto, los de su empresa y los propios. */
const visibleRolesWhere = (ctx) => ({
  [Op.or]: [
    { isSystem: true, scope: 'complex' },
    { complexId: ctx.complexId },
    ...(ctx.companyId ? [{ companyId: ctx.companyId, scope: 'complex' }] : []),
  ],
});

/** Un rol es editable solo si es personalizado de este conjunto. */
const isEditableRole = (ctx, role) => !role.isSystem && role.complexId === ctx.complexId;

async function findVisibleRole(ctx, id) {
  const role = await Role.findOne({ where: { [Op.and]: [{ id }, visibleRolesWhere(ctx)] } });
  if (!role) throw NotFound('Rol');
  return role;
}

async function roleCodes(roleId) {
  const rows = await RolePermission.findAll({ where: { roleId }, include: [{ model: Permission, as: 'permission', attributes: ['code'] }] });
  return rows.map((r) => r.permission?.code).filter(Boolean).sort();
}

/** Permisos del catálogo por código (solo los que un conjunto administra). Falla si alguno no existe. */
async function permissionsByCode(codes) {
  const unique = [...new Set(codes)];
  if (!unique.length) return [];
  const rows = await Permission.findAll({ where: { code: unique, module: { [Op.notIn]: HIDDEN_MODULES } } });
  if (rows.length !== unique.length) {
    const found = new Set(rows.map((p) => p.code));
    throw NotFound(`Permiso ${unique.filter((c) => !found.has(c)).join(', ')}`);
  }
  return rows;
}

const canAssign = (ctx, code) => ctx.isPlatformAdmin || ctx.permissions.has(code);

/** Exige que el usuario actual tenga todos los permisos que pretende conceder. */
function assertAssignable(ctx, codes, what = 'conceder') {
  const missing = [...new Set(codes)].filter((c) => !canAssign(ctx, c));
  if (missing.length) throw Forbidden(`No puedes ${what} permisos que tú no tienes: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`, 'PERMISSION_ESCALATION');
}

module.exports = { HIDDEN_MODULES, visibleRolesWhere, isEditableRole, findVisibleRole, roleCodes, permissionsByCode, canAssign, assertAssignable };
