'use strict';
/**
 * Usuarios del conjunto = sus membresías (un usuario puede tener varios roles en el mismo conjunto).
 *
 *   GET    /memberships                      listado (usuario, rol y persona); filtros status, roleId, search
 *   GET    /memberships/:id                  detalle con los permisos del rol y las excepciones del usuario
 *   POST   /memberships                      invitar: crea el usuario si no existe (pendiente) y le envía el enlace para crear su contraseña
 *   PATCH  /memberships/:id                  rol, persona, estado (activo/suspendido) y vigencia
 *   DELETE /memberships/:id                  revoca el acceso (queda en el historial)
 *   POST   /memberships/:id/resend-invitation
 *   PUT    /memberships/:id/permissions      excepciones { grant: [], revoke: [] }: reemplazan las anteriores
 *
 * Nadie modifica su propia membresía ni la de alguien con permisos que él no tiene (ver access.js).
 */
const express = require('express');
const { z } = require('zod');
const { Op, col, where: sqlWhere } = require('sequelize');
const env = require('../../config/env');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created, noContent } = require('../../core/http');
const { idParams } = require('../../core/crudRouter');
const { sha256, randomToken } = require('../../core/crypto');
const { BadRequest, Conflict, Forbidden, NotFound } = require('../../core/errors');
const { sendMail } = require('../../integrations/messaging/email.service');
const { clearPermissionCache } = require('../auth/permissions.service');
const { sequelize, Membership, MembershipPermission, Permission, Person, Role, User } = require('../../models');
const { findVisibleRole, roleCodes, permissionsByCode, assertAssignable } = require('./access');

const INVITE_DAYS = 7;
const uuid = z.string().uuid();
const codes = z.array(z.string().trim().min(3).max(100)).max(500);
const LIVE = ['active', 'invited', 'suspended'];

const include = [
  { model: User, as: 'user', attributes: ['id', 'email', 'firstName', 'lastName', 'phone', 'status', 'lastLoginAt'] },
  { model: Role, as: 'role', attributes: ['id', 'code', 'name', 'isSystem'] },
  { model: Person, as: 'person', attributes: ['id', 'fullName', 'documentNumber'], required: false },
];

const listQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().max(100).optional(),
  status: z.enum(['invited', 'active', 'suspended', 'revoked', 'expired']).optional(),
  roleId: uuid.optional(),
}).passthrough();

const inviteBody = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().max(100).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  roleId: uuid,
  personId: uuid.nullable().optional(),
  validUntil: z.coerce.date().nullable().optional(),
}).strict();

const updateBody = z.object({
  roleId: uuid,
  personId: uuid.nullable(),
  status: z.enum(['active', 'suspended']),
  validUntil: z.coerce.date().nullable(),
}).partial().strict();

const overridesBody = z.object({ grant: codes.default([]), revoke: codes.default([]) }).strict();

async function findMembership(ctx, id) {
  const m = await Membership.findOne({ where: { id, complexId: ctx.complexId }, include });
  if (!m) throw NotFound('Usuario del conjunto');
  return m;
}

async function overridesOf(membershipId) {
  const rows = await MembershipPermission.findAll({ where: { membershipId }, include: [{ model: Permission, as: 'permission', attributes: ['code'] }] });
  return rows.filter((o) => o.permission).map((o) => ({ code: o.permission.code, isGranted: o.isGranted }));
}

/** Permisos efectivos de la membresía: los del rol más las concesiones, menos las revocaciones. */
const effective = (role, overrides) => {
  const set = new Set(role);
  for (const o of overrides) o.isGranted ? set.add(o.code) : set.delete(o.code);
  return [...set].sort();
};

async function detail(ctx, id) {
  const m = await findMembership(ctx, id);
  const [rolePermissions, overrides] = await Promise.all([roleCodes(m.roleId), overridesOf(m.id)]);
  return { ...m.toJSON(), isSelf: m.userId === ctx.userId, rolePermissions, overrides, permissions: effective(rolePermissions, overrides) };
}

/** Exige poder administrar la membresía: no la propia y sin que el otro tenga permisos que uno no tiene. */
async function assertManageable(ctx, m) {
  if (m.userId === ctx.userId && !ctx.isPlatformAdmin) throw Forbidden('No puedes modificar tu propio acceso', 'SELF_MEMBERSHIP');
  const perms = effective(await roleCodes(m.roleId), await overridesOf(m.id));
  assertAssignable(ctx, perms, 'administrar a alguien con');
}

async function assertPerson(ctx, personId) {
  if (personId && !(await Person.count({ where: { id: personId, complexId: ctx.complexId } }))) throw NotFound('Persona');
}

async function assertAssignableRole(ctx, roleId) {
  const role = await findVisibleRole(ctx, roleId);
  if (!role.isActive) throw BadRequest('El rol está inactivo');
  assertAssignable(ctx, await roleCodes(role.id), 'asignar un rol con');
  return role;
}

/**
 * Invitación: un token de un solo uso (vence en INVITE_DAYS días) para que el usuario cree su contraseña. Se guarda en la
 * transacción de la petición porque el usuario puede haberse creado en ella. Anula las invitaciones anteriores.
 */
async function sendInvitation(user, complexName) {
  const token = randomToken(32);
  await sequelize.query(`UPDATE user_tokens SET used_at = now() WHERE user_id = :userId AND token_type = 'invitation' AND used_at IS NULL`, { replacements: { userId: user.id } });
  await sequelize.query(
    `INSERT INTO user_tokens (user_id, token_type, token_hash, expires_at) VALUES (:userId, 'invitation', :hash, now() + make_interval(days => :days))`,
    { replacements: { userId: user.id, hash: sha256(token), days: INVITE_DAYS } });
  await sendMail({ to: user.email, subject: `Invitación a ${complexName || 'tu conjunto'}`,
    text: `Hola ${user.firstName}, te dieron acceso a ${complexName || 'tu conjunto'}. Crea tu contraseña (el enlace vence en ${INVITE_DAYS} días): ${env.APP_URL}/reset-password?token=${token}&invite=1` });
}

async function complexName(ctx) {
  const [row] = await sequelize.query(`SELECT name FROM complexes WHERE id = :id`, { replacements: { id: ctx.complexId }, type: sequelize.QueryTypes.SELECT });
  return row?.name || null;
}

const r = express.Router();

r.get('/', authorize('users.view'), validate({ query: listQuery }), route(async (req) => {
  const { ctx } = req;
  const { page = 1, limit = 25, search, status, roleId } = req.query;
  const conds = [{ complexId: ctx.complexId }];
  if (status) conds.push({ status });
  if (roleId) conds.push({ roleId });
  if (search) {
    const like = { [Op.iLike]: `%${String(search).replace(/[%_]/g, '\\$&')}%` };
    conds.push({ [Op.or]: ['user.email', 'user.first_name', 'user.last_name', 'person.full_name'].map((c) => sqlWhere(col(c), like)) });
  }
  const lim = Math.min(Number(limit) || 25, 100);
  const pg = Math.max(Number(page) || 1, 1);
  const { rows, count } = await Membership.findAndCountAll({
    where: { [Op.and]: conds }, include, distinct: true,
    order: [[sequelize.literal(`CASE "Membership"."status" WHEN 'invited' THEN 0 WHEN 'active' THEN 1 WHEN 'suspended' THEN 2 ELSE 3 END`), 'ASC'], ['createdAt', 'DESC']],
    limit: lim, offset: (pg - 1) * lim,
  });
  const data = rows.map((m) => ({ ...m.toJSON(), isSelf: m.userId === ctx.userId }));
  return ok(data, { page: pg, limit: lim, total: count, pages: Math.ceil(count / lim) });
}));

r.get('/:id', authorize('users.view'), validate({ params: idParams }), route(async (req) => ok(await detail(req.ctx, req.params.id))));

r.post('/', authorize('users.invite', 'users.create'), validate({ body: inviteBody }), route(async (req) => {
  const { ctx } = req;
  const { email, firstName, lastName, phone, roleId, personId, validUntil } = req.body;
  await assertAssignableRole(ctx, roleId);
  await assertPerson(ctx, personId);

  let user = await User.findOne({ where: { email } });
  if (!user) user = await User.create({ email, firstName, lastName: lastName || null, phone: phone || null, status: 'pending', createdBy: ctx.userId });

  const now = new Date();
  let m = await Membership.findOne({ where: { userId: user.id, roleId, complexId: ctx.complexId } });
  if (m && LIVE.includes(m.status)) throw Conflict('Ese usuario ya tiene ese rol en el conjunto', 'MEMBERSHIP_EXISTS');
  const data = { status: 'active', personId: personId || null, validUntil: validUntil || null, invitedBy: ctx.userId, invitedAt: now };
  if (m) await m.update({ ...data, validFrom: now, updatedBy: ctx.userId }); // vuelve a dar acceso a una membresía revocada o vencida
  else m = await Membership.create({ ...data, userId: user.id, roleId, complexId: ctx.complexId, companyId: null, createdBy: ctx.userId });

  // Solo quien no tiene contraseña necesita el enlace; a los demás les basta entrar y escoger el conjunto.
  const name = await complexName(ctx);
  const invitationSent = user.status === 'pending' || !user.passwordHash;
  if (invitationSent) await sendInvitation(user, name);
  else await sendMail({ to: user.email, subject: `Acceso a ${name || 'un conjunto'}`, text: `Hola ${user.firstName}, ahora tienes acceso a ${name || 'un nuevo conjunto'}. Entra con tu cuenta de siempre: ${env.APP_URL}/login` });

  clearPermissionCache();
  return created({ ...(await detail(ctx, m.id)), invitationSent });
}));

r.patch('/:id', authorize('users.update'), validate({ params: idParams, body: updateBody }), route(async (req) => {
  const { ctx } = req;
  const m = await findMembership(ctx, req.params.id);
  await assertManageable(ctx, m);
  if (!LIVE.includes(m.status)) throw Conflict('El acceso está revocado o vencido: invítalo de nuevo', 'MEMBERSHIP_CLOSED');
  const dto = req.body;
  if (dto.roleId && dto.roleId !== m.roleId) await assertAssignableRole(ctx, dto.roleId);
  if (dto.personId !== undefined) await assertPerson(ctx, dto.personId);
  if (dto.validUntil && dto.validUntil <= m.validFrom) throw BadRequest('La vigencia debe terminar después de su inicio');
  await m.update({ ...dto, updatedBy: ctx.userId });
  clearPermissionCache();
  return ok(await detail(ctx, m.id));
}));

r.delete('/:id', authorize('users.delete'), validate({ params: idParams }), route(async (req) => {
  const { ctx } = req;
  const m = await findMembership(ctx, req.params.id);
  await assertManageable(ctx, m);
  await m.update({ status: 'revoked', isDefault: false, updatedBy: ctx.userId });
  clearPermissionCache();
  return noContent();
}));

r.post('/:id/resend-invitation', authorize('users.invite', 'users.create'), validate({ params: idParams }), route(async (req) => {
  const { ctx } = req;
  const m = await findMembership(ctx, req.params.id);
  if (!LIVE.includes(m.status)) throw Conflict('El acceso está revocado o vencido: invítalo de nuevo', 'MEMBERSHIP_CLOSED');
  const user = await User.findByPk(m.userId);
  if (!user || (user.status !== 'pending' && user.passwordHash)) throw Conflict('El usuario ya activó su cuenta', 'ALREADY_ACTIVE');
  await sendInvitation(user, await complexName(ctx));
  await m.update({ invitedAt: new Date(), invitedBy: ctx.userId });
  return ok({ invitationSent: true });
}));

r.put('/:id/permissions', authorize('roles.assign_permissions'), validate({ params: idParams, body: overridesBody }), route(async (req) => {
  const { ctx } = req;
  const m = await findMembership(ctx, req.params.id);
  await assertManageable(ctx, m);
  const role = new Set(await roleCodes(m.roleId));
  // Una concesión de algo que el rol ya trae, o una revocación de algo que no trae, no cambia nada: se descartan.
  const grant = [...new Set(req.body.grant)].filter((c) => !role.has(c));
  const revoke = [...new Set(req.body.revoke)].filter((c) => role.has(c));
  if (grant.some((c) => revoke.includes(c))) throw BadRequest('Un permiso no puede concederse y revocarse a la vez');
  assertAssignable(ctx, grant);
  const [g, rv] = await Promise.all([permissionsByCode(grant), permissionsByCode(revoke)]);
  // La tabla tiene UNIQUE (membership_id, permission_id) sin excluir los borrados: se eliminan de verdad.
  await MembershipPermission.destroy({ where: { membershipId: m.id }, force: true });
  const rows = [...g.map((p) => ({ permissionId: p.id, isGranted: true })), ...rv.map((p) => ({ permissionId: p.id, isGranted: false }))];
  if (rows.length) await MembershipPermission.bulkCreate(rows.map((x) => ({ ...x, membershipId: m.id, createdBy: ctx.userId })));
  clearPermissionCache();
  return ok(await detail(ctx, m.id));
}));

module.exports = r;
