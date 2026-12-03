'use strict';
/**
 * Límites del plan contratado, contados POR EMPRESA (la suma de todos sus conjuntos): el plan lo contrata la empresa.
 *
 *   conjuntos       complexes vivos de la empresa                                    plans.max_complexes
 *   inmuebles       units vivas de sus conjuntos                                     plans.max_units
 *   usuarios        personas con acceso de trabajo (cualquier rol salvo residente     plans.max_users
 *                   y propietario), activas o invitadas; cada persona cuenta una vez
 *   almacenamiento  archivos subidos en sus conjuntos (MB)                           plans.max_storage_mb
 *
 * NULL = ilimitado. Sin suscripción vigente no hay límites que aplicar (el acceso ya lo corta el tenant). El
 * superadministrador no está limitado. Las consultas usan la conexión administrativa (cruzan conjuntos de la empresa).
 */
const { adminQuery } = require('../config/database');
const { Conflict } = require('./errors');

const LIVE_SUBSCRIPTION = ['trialing', 'active', 'past_due'];
/** Roles que no consumen cupo de usuarios: los habitantes del conjunto. */
const COMMUNITY_ROLES = ['resident', 'owner'];
const MB = 1024 * 1024;

const COUNT = {
  complexes: `SELECT count(*)::int AS n FROM complexes WHERE company_id = :companyId AND deleted_at IS NULL`,
  units: `SELECT count(*)::int AS n FROM units u JOIN complexes c ON c.id = u.complex_id
           WHERE c.company_id = :companyId AND c.deleted_at IS NULL AND u.deleted_at IS NULL`,
  users: `SELECT count(DISTINCT m.user_id)::int AS n FROM memberships m JOIN roles r ON r.id = m.role_id
            LEFT JOIN complexes c ON c.id = m.complex_id
           WHERE m.deleted_at IS NULL AND m.status IN ('active','invited') AND r.code NOT IN (:community)
             AND (m.company_id = :companyId OR (c.company_id = :companyId AND c.deleted_at IS NULL))`,
  storage: `SELECT COALESCE(sum(f.size_bytes), 0)::bigint AS n FROM files f JOIN complexes c ON c.id = f.complex_id
             WHERE c.company_id = :companyId AND f.deleted_at IS NULL`,
};

const LIMITS = {
  complexes: { column: 'maxComplexes', noun: 'conjunto(s)' },
  units: { column: 'maxUnits', noun: 'inmueble(s)' },
  users: { column: 'maxUsers', noun: 'usuario(s) de trabajo' },
  storage: { column: 'maxStorageMb', noun: 'MB de archivos' },
};

/** Plan vigente de la empresa (null si no tiene suscripción vigente). */
async function planOf(companyId) {
  const [p] = await adminQuery(`SELECT p.id, p.code, p.name, p.max_complexes AS "maxComplexes", p.max_units AS "maxUnits", p.max_users AS "maxUsers",
      p.max_storage_mb AS "maxStorageMb", s.status AS "subscriptionStatus"
      FROM subscriptions s JOIN plans p ON p.id = s.plan_id
     WHERE s.company_id = :companyId AND s.deleted_at IS NULL AND s.status IN (:live)
     ORDER BY s.created_at DESC LIMIT 1`, { companyId, live: LIVE_SUBSCRIPTION });
  return p || null;
}

async function count(kind, companyId) {
  const [r] = await adminQuery(COUNT[kind], { companyId, community: COMMUNITY_ROLES });
  const n = Number(r?.n || 0);
  return kind === 'storage' ? n / MB : n;
}

const round = (v) => Math.round(v * 100) / 100;

/** Una medida: usado, límite (null = ilimitado), porcentaje y si está cerca (≥ 80 %) o lleno. */
function measure(used, limit) {
  const lim = limit === null || limit === undefined ? null : Number(limit);
  const pct = lim ? Math.min(100, Math.round((used / lim) * 100)) : null;
  return { used: round(used), limit: lim, percent: pct, nearLimit: pct !== null && pct >= 80, atLimit: lim !== null && used >= lim };
}

/** Consumo del plan de la empresa: { plan, complexes, units, users, storageMb }. */
async function usage(companyId) {
  const [plan, complexes, units, users, storage] = await Promise.all([
    planOf(companyId), count('complexes', companyId), count('units', companyId), count('users', companyId), count('storage', companyId),
  ]);
  return {
    plan: plan ? { id: plan.id, code: plan.code, name: plan.name, subscriptionStatus: plan.subscriptionStatus } : null,
    complexes: measure(complexes, plan?.maxComplexes),
    units: measure(units, plan?.maxUnits),
    users: measure(users, plan?.maxUsers),
    storageMb: measure(storage, plan?.maxStorageMb),
  };
}

/**
 * Lanza 409 PLAN_LIMIT si agregar `amount` (unidades, o MB en storage) supera el plan de la empresa.
 * ctx: el del tenant (companyId, isPlatformAdmin) o { companyId } para la consola.
 */
async function assertWithin(ctx, kind, amount = 1) {
  if (ctx.isPlatformAdmin || !ctx.companyId) return;
  const plan = await planOf(ctx.companyId);
  const limit = plan?.[LIMITS[kind].column];
  if (limit === null || limit === undefined) return;
  const used = await count(kind, ctx.companyId);
  if (used + amount <= Number(limit)) return;
  const { noun } = LIMITS[kind];
  const shown = kind === 'storage' ? round(used) : used;
  throw Conflict(`Tu plan ${plan.name} permite ${limit} ${noun} para toda la empresa y ya van ${shown}. Pide a la plataforma un plan mayor.`, 'PLAN_LIMIT');
}

/**
 * Antes de dar un acceso de trabajo: solo consume cupo si el rol no es de la comunidad y la persona no tenía ya otro
 * acceso de trabajo en la empresa (cada persona cuenta una vez).
 */
async function assertUserSeat(ctx, userId, roleId) {
  if (ctx.isPlatformAdmin || !ctx.companyId) return;
  const [role] = await adminQuery(`SELECT code FROM roles WHERE id = :roleId`, { roleId });
  if (!role || COMMUNITY_ROLES.includes(role.code)) return;
  if (userId) {
    const [seat] = await adminQuery(`SELECT 1 AS ok FROM memberships m JOIN roles r ON r.id = m.role_id LEFT JOIN complexes c ON c.id = m.complex_id
       WHERE m.user_id = :userId AND m.deleted_at IS NULL AND m.status IN ('active','invited') AND r.code NOT IN (:community)
         AND (m.company_id = :companyId OR c.company_id = :companyId) LIMIT 1`, { userId, companyId: ctx.companyId, community: COMMUNITY_ROLES });
    if (seat) return;
  }
  await assertWithin(ctx, 'users', 1);
}

module.exports = { usage, assertWithin, assertUserSeat, measure, COMMUNITY_ROLES };
