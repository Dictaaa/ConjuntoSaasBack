'use strict';
/**
 * Roles del conjunto. Los del sistema (y los de la empresa) se consultan; los personalizados del conjunto se crean, editan y
 * eliminan. Los permisos de un rol se envían como lista de códigos y reemplazan a los anteriores.
 */
const express = require('express');
const { z } = require('zod');
const { Op, literal } = require('sequelize');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created, noContent } = require('../../core/http');
const { idParams } = require('../../core/crudRouter');
const { Conflict, Forbidden } = require('../../core/errors');
const { clearPermissionCache } = require('../auth/permissions.service');
const { Role, RolePermission, Membership } = require('../../models');
const { visibleRolesWhere, isEditableRole, findVisibleRole, roleCodes, permissionsByCode, assertAssignable } = require('./access');

const codes = z.array(z.string().trim().min(3).max(100)).max(500);
const base = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,59}$/, 'Usa minúsculas, números y guion bajo'),
  description: z.string().trim().max(500).nullable(),
  isActive: z.boolean(),
  permissions: codes,
}).strict();
const query = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().max(100).optional(),
  kind: z.enum(['system', 'custom']).optional(),
  isActive: z.enum(['true', 'false']).optional(),
}).passthrough();

const slug = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'rol';

/** Cuántos permisos tiene y cuántas membresías vigentes del conjunto lo usan. */
const counters = (ctx) => [
  [literal(`(SELECT count(*)::int FROM role_permissions rp WHERE rp.role_id = "Role"."id")`), 'permissionCount'],
  [literal(`(SELECT count(*)::int FROM memberships m WHERE m.role_id = "Role"."id" AND m.deleted_at IS NULL AND m.status IN ('active','invited','suspended') AND m.complex_id = ${Role.sequelize.escape(ctx.complexId)})`), 'memberCount'],
];

const present = (ctx, role, extra = {}) => ({ ...role.toJSON(), editable: isEditableRole(ctx, role), ...extra });

async function detail(ctx, id) {
  await findVisibleRole(ctx, id);
  const role = await Role.findByPk(id, { attributes: { include: counters(ctx) } });
  return present(ctx, role, { permissions: await roleCodes(id) });
}

async function setPermissions(roleId, list) {
  const perms = await permissionsByCode(list);
  await RolePermission.destroy({ where: { roleId } });
  if (perms.length) await RolePermission.bulkCreate(perms.map((p) => ({ roleId, permissionId: p.id })));
}

async function editableRole(ctx, id) {
  const role = await findVisibleRole(ctx, id);
  if (!isEditableRole(ctx, role)) throw Forbidden('Los roles del sistema y de la empresa no se modifican desde el conjunto', 'SYSTEM_ROLE');
  return role;
}

const r = express.Router();

r.get('/', authorize('roles.view', 'users.view'), validate({ query }), route(async (req) => {
  const { ctx } = req;
  const { page = 1, limit = 50, search, kind, isActive } = req.query;
  const conds = [visibleRolesWhere(ctx)];
  if (kind) conds.push({ isSystem: kind === 'system' });
  if (isActive) conds.push({ isActive: isActive === 'true' });
  if (search) {
    const like = `%${String(search).replace(/[%_]/g, '\\$&')}%`;
    conds.push({ [Op.or]: [{ name: { [Op.iLike]: like } }, { code: { [Op.iLike]: like } }] });
  }
  const lim = Math.min(Number(limit) || 50, 100);
  const pg = Math.max(Number(page) || 1, 1);
  const { rows, count } = await Role.findAndCountAll({
    where: { [Op.and]: conds }, attributes: { include: counters(ctx) },
    order: [['isSystem', 'DESC'], ['name', 'ASC']], limit: lim, offset: (pg - 1) * lim,
  });
  return ok(rows.map((x) => present(ctx, x)), { page: pg, limit: lim, total: count, pages: Math.ceil(count / lim) });
}));

r.get('/:id', authorize('roles.view', 'users.view'), validate({ params: idParams }), route(async (req) => ok(await detail(req.ctx, req.params.id))));

r.post('/', authorize('roles.create'), validate({ body: base.partial({ code: true, description: true, isActive: true }).extend({ permissions: codes.default([]) }) }),
  route(async (req) => {
    const { ctx } = req;
    const { permissions, ...dto } = req.body;
    assertAssignable(ctx, permissions);
    const role = await Role.create({ ...dto, code: dto.code || `${slug(dto.name)}_${Date.now().toString(36).slice(-4)}`,
      scope: 'complex', complexId: ctx.complexId, companyId: null, isSystem: false, createdBy: ctx.userId });
    await setPermissions(role.id, permissions);
    clearPermissionCache();
    return created(await detail(ctx, role.id));
  }));

r.patch('/:id', authorize('roles.update'), validate({ params: idParams, body: base.partial().omit({ code: true }) }), route(async (req) => {
  const { ctx } = req;
  const role = await editableRole(ctx, req.params.id);
  const { permissions, ...dto } = req.body;
  if (permissions) {
    // Quitar permisos siempre se puede; agregar, solo los que uno tiene.
    const current = new Set(await roleCodes(role.id));
    assertAssignable(ctx, permissions.filter((c) => !current.has(c)));
    await setPermissions(role.id, permissions);
  }
  if (Object.keys(dto).length) await role.update({ ...dto, updatedBy: ctx.userId });
  clearPermissionCache();
  return ok(await detail(ctx, role.id));
}));

r.delete('/:id', authorize('roles.delete'), validate({ params: idParams }), route(async (req) => {
  const { ctx } = req;
  const role = await editableRole(ctx, req.params.id);
  const inUse = await Membership.count({ where: { roleId: role.id, status: { [Op.in]: ['active', 'invited', 'suspended'] } } });
  if (inUse) throw Conflict(`El rol lo tienen ${inUse} usuario(s): cámbiales el rol antes de eliminarlo`, 'ROLE_IN_USE');
  await RolePermission.destroy({ where: { roleId: role.id } });
  await role.destroy();
  clearPermissionCache();
  return noContent();
}));

module.exports = r;
