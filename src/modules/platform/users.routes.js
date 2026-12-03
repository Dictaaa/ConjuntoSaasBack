'use strict';
/**
 * Usuarios de toda la plataforma y superadministradores.
 *   GET   /platform/users              filtros status, platformAdmin, search
 *   GET   /platform/users/:id          con sus accesos (membresías) en empresas y conjuntos
 *   POST  /platform/users              nuevo superadministrador: si el correo no tiene cuenta se crea y se invita
 *   PATCH /platform/users/:id          estado (activo/bloqueado/deshabilitado) y superadministrador
 *   POST  /platform/users/:id/resend-invitation
 * Nadie se bloquea ni se quita el rol a sí mismo, y siempre queda al menos un superadministrador activo.
 * Bloquear o deshabilitar cierra sus sesiones.
 */
const express = require('express');
const { z } = require('zod');
const { adminSequelize } = require('../../config/database');
const validate = require('../../middlewares/validate');
const { clearSessionCache } = require('../../middlewares/authenticate');
const { idParams } = require('../../core/crudRouter');
const { route, ok, created } = require('../../core/http');
const { BadRequest, Conflict, NotFound } = require('../../core/errors');
const { sendInvitation, sendAccessNotice } = require('../auth/invitation');
const db = require('./platform.db');
const { adminBody } = require('./platform.schemas');

const USER_STATUSES = ['pending', 'active', 'blocked', 'disabled'];
const updateBody = z.object({ status: z.enum(['active', 'blocked', 'disabled']).optional(), isPlatformAdmin: z.boolean().optional() }).strict();
const flag = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean().optional());
const listQuery = z.object({ page: z.coerce.number().optional(), limit: z.coerce.number().optional(), sort: z.string().max(60).optional(),
  search: z.string().max(100).optional(), status: z.enum(USER_STATUSES).optional(), platformAdmin: flag });

const SORT = { email: 'u.email', firstName: 'u.first_name', lastLoginAt: 'u.last_login_at', createdAt: 'u.created_at', status: 'u.status' };
const COLS = `u.id, u.email, u.first_name, u.last_name, u.phone, u.status, u.is_platform_admin, u.last_login_at, u.locked_until,
  u.email_verified_at, u.mfa_enabled, u.created_at, (u.password_hash IS NOT NULL) AS has_password,
  (SELECT count(*)::int FROM memberships m WHERE m.user_id = u.id AND m.deleted_at IS NULL AND m.status = 'active') AS membership_count`;
const fullName = (u) => [u.firstName, u.lastName].filter(Boolean).join(' ');

async function findUser(id, t = null) {
  const u = await db.one(`SELECT ${COLS} FROM users u WHERE u.id = :id AND u.deleted_at IS NULL`, { id }, t);
  if (!u) throw NotFound('Usuario');
  return { ...u, fullName: fullName(u) };
}

async function detail(id, selfId) {
  const u = await findUser(id);
  const memberships = await db.select(`
    SELECT m.id, m.status, m.valid_until, m.created_at, r.code AS role_code, r.name AS role_name,
           c.id AS complex_id, c.name AS complex_name, mc.id AS company_id, COALESCE(mc.trade_name, mc.legal_name, cmc.trade_name, cmc.legal_name) AS company_name
      FROM memberships m JOIN roles r ON r.id = m.role_id
      LEFT JOIN complexes c ON c.id = m.complex_id
      LEFT JOIN management_companies mc ON mc.id = m.company_id
      LEFT JOIN management_companies cmc ON cmc.id = c.company_id
     WHERE m.user_id = :id AND m.deleted_at IS NULL
     ORDER BY CASE m.status WHEN 'active' THEN 0 WHEN 'invited' THEN 1 ELSE 2 END, m.created_at DESC`, { id });
  return { ...u, isSelf: u.id === selfId, memberships };
}

/** Siempre debe quedar otro superadministrador activo. */
async function assertAnotherAdmin(t, userId) {
  const row = await db.one(`SELECT count(*)::int AS n FROM users WHERE is_platform_admin AND status = 'active' AND deleted_at IS NULL AND id <> :userId`, { userId }, t);
  if (!row.n) throw Conflict('Debe quedar al menos un superadministrador activo', 'LAST_PLATFORM_ADMIN');
}

const r = express.Router();

r.get('/', validate({ query: listQuery }), route(async (req) => {
  const q = req.query;
  const p = db.paging(q, SORT, 'u.created_at DESC');
  const where = ['u.deleted_at IS NULL'];
  if (q.status) where.push('u.status = :status');
  if (q.platformAdmin !== undefined) where.push('u.is_platform_admin = :platformAdmin');
  if (q.search) where.push(`(u.email ILIKE :like OR u.first_name ILIKE :like OR u.last_name ILIKE :like OR concat_ws(' ', u.first_name, u.last_name) ILIKE :like)`);
  const rows = await db.select(`SELECT ${COLS}, count(*) OVER()::int AS total FROM users u WHERE ${where.join(' AND ')} ORDER BY ${p.order} LIMIT :limit OFFSET :offset`,
    { status: q.status ?? null, platformAdmin: q.platformAdmin ?? null, like: db.like(q.search ?? ''), limit: p.limit, offset: p.offset });
  const { rows: data, meta } = db.pageResult(rows, p);
  return ok(data.map((u) => ({ ...u, fullName: fullName(u), isSelf: u.id === req.platform.userId })), meta);
}));

r.get('/:id', validate({ params: idParams }), route(async (req) => ok(await detail(req.params.id, req.platform.userId))));

r.post('/', validate({ body: adminBody }), route(async (req) => {
  const by = req.platform.userId;
  const { email, firstName, lastName } = req.body;
  const result = await db.tx(by, async (t) => {
    let u = await db.one(`SELECT id, email, first_name, status, password_hash, is_platform_admin FROM users WHERE email = :email AND deleted_at IS NULL`, { email }, t);
    if (u?.isPlatformAdmin) throw Conflict('Ese usuario ya es superadministrador', 'ALREADY_PLATFORM_ADMIN');
    if (u && u.status !== 'active' && u.status !== 'pending') throw Conflict('La cuenta está bloqueada o deshabilitada: actívala primero', 'ACCOUNT_INACTIVE');
    if (u) await db.exec(`UPDATE users SET is_platform_admin = true, updated_by = :by WHERE id = :id`, { id: u.id, by }, t);
    else {
      const id = await db.insert('users', { email, firstName, lastName: lastName || null, status: 'pending', isPlatformAdmin: true, createdBy: by }, t);
      u = { id, email, firstName, status: 'pending', passwordHash: null };
    }
    const invitationSent = u.status === 'pending' || !u.passwordHash;
    if (invitationSent) await sendInvitation(u, 'la consola de la plataforma', { db: adminSequelize, transaction: t });
    else await sendAccessNotice(u, 'la consola de la plataforma');
    return { id: u.id, invitationSent };
  });
  return created({ ...(await detail(result.id, by)), invitationSent: result.invitationSent });
}));

r.patch('/:id', validate({ params: idParams, body: updateBody }), route(async (req) => {
  const by = req.platform.userId;
  const { status, isPlatformAdmin } = req.body;
  await db.tx(by, async (t) => {
    const u = await findUser(req.params.id, t);
    const self = u.id === by;
    if (self && status && status !== u.status) throw BadRequest('No puedes cambiar el estado de tu propia cuenta');
    if (self && isPlatformAdmin === false) throw BadRequest('No puedes quitarte el rol de superadministrador');
    if (status === 'active' && u.status === 'pending') throw BadRequest('La cuenta se activa cuando el usuario crea su contraseña');
    const losesAdmin = u.isPlatformAdmin && u.status === 'active' && (isPlatformAdmin === false || (status && status !== 'active'));
    if (losesAdmin) await assertAnotherAdmin(t, u.id);
    await db.exec(`UPDATE users SET status = COALESCE(:status, status), is_platform_admin = COALESCE(:isPlatformAdmin, is_platform_admin),
        failed_login_attempts = CASE WHEN :status = 'active' THEN 0 ELSE failed_login_attempts END,
        locked_until = CASE WHEN :status = 'active' THEN NULL ELSE locked_until END, updated_by = :by WHERE id = :id`,
    { id: u.id, status: status ?? null, isPlatformAdmin: isPlatformAdmin ?? null, by }, t);
    if (status && status !== 'active') await db.exec(`UPDATE user_sessions SET revoked_at = now() WHERE user_id = :id AND revoked_at IS NULL`, { id: u.id }, t);
  });
  clearSessionCache();
  return ok(await detail(req.params.id, by));
}));

r.post('/:id/resend-invitation', validate({ params: idParams }), route(async (req) => {
  const by = req.platform.userId;
  await db.tx(by, async (t) => {
    const u = await findUser(req.params.id, t);
    if (u.status !== 'pending' || u.hasPassword) throw Conflict('El usuario ya activó su cuenta', 'ALREADY_ACTIVE');
    await sendInvitation(u, u.isPlatformAdmin ? 'la consola de la plataforma' : 'la plataforma', { db: adminSequelize, transaction: t });
  });
  return ok({ sent: true });
}));

module.exports = r;
