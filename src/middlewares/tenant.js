'use strict';
/**
 * Resuelve el conjunto activo (header X-Complex-Id) y construye req.ctx:
 *   { userId, complexId, companyId, personId, roles[], permissions:Set, isPlatformAdmin }
 * Acceso permitido si el usuario tiene membresía:
 *   - directa en el conjunto, o
 *   - a nivel de la empresa administradora dueña del conjunto, o
 *   - es superadministrador de plataforma.
 * También bloquea ESCRITURAS si la suscripción de la empresa no está vigente.
 */
const { adminQuery } = require('../config/database');
const repo = require('../modules/auth/auth.repository');
const { permissionsForMemberships } = require('../modules/auth/permissions.service');
const TtlCache = require('../core/cache');
const { BadRequest, Forbidden, NotFound, PaymentRequired } = require('../core/errors');
const subscription = require('../core/subscription');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const complexCache = new TtlCache(30_000);

const loadComplex = (id) => complexCache.wrap(id, async () => (await adminQuery(
  `SELECT c.id, c.company_id, c.status, c.timezone,
          s.status AS sub_status, s.trial_ends_at, s.current_period_end, s.cancel_at_period_end
     FROM complexes c
     LEFT JOIN LATERAL (SELECT status, trial_ends_at, current_period_end, cancel_at_period_end FROM subscriptions
        WHERE company_id = c.company_id AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1) s ON true
    WHERE c.id = :id AND c.deleted_at IS NULL`, { id }))[0] || null);

module.exports = async (req, _res, next) => {
  try {
    const complexId = req.get('x-complex-id');
    if (!complexId || !UUID.test(complexId)) throw BadRequest('Falta el header X-Complex-Id (uuid)');

    const [user, complex] = await Promise.all([repo.findUserById(req.auth.userId), loadComplex(complexId)]);
    if (!user || user.status !== 'active') throw Forbidden('Cuenta deshabilitada', 'ACCOUNT_INACTIVE');
    if (!complex) throw NotFound('Conjunto');

    const ms = await adminQuery(
      `SELECT m.id, m.person_id, r.code AS role_code FROM memberships m JOIN roles r ON r.id = m.role_id
        WHERE m.user_id = :userId AND m.deleted_at IS NULL AND m.status = 'active'
          AND (m.valid_until IS NULL OR m.valid_until > now())
          AND (m.complex_id = :complexId OR (m.complex_id IS NULL AND m.company_id = :companyId))`,
      { userId: user.id, complexId, companyId: complex.company_id });

    const isPlatformAdmin = user.is_platform_admin === true;
    if (!ms.length && !isPlatformAdmin) throw Forbidden('No perteneces a este conjunto', 'NO_MEMBERSHIP');
    if (!['active', 'onboarding'].includes(complex.status) && !isPlatformAdmin) throw Forbidden('Conjunto inactivo', 'COMPLEX_INACTIVE');
    // Suscripción sin servicio (estado o fechas, con días de gracia): solo lectura
    const sub = complex.sub_status ? {
      status: complex.sub_status, trialEndsAt: complex.trial_ends_at, currentPeriodEnd: complex.current_period_end, cancelAtPeriodEnd: complex.cancel_at_period_end,
    } : null;
    if (req.method !== 'GET' && !isPlatformAdmin && !subscription.isLive(sub)) throw PaymentRequired();

    req.ctx = {
      userId: user.id, complexId, companyId: complex.company_id, isPlatformAdmin,
      personId: ms.find((m) => m.person_id)?.person_id || null,
      roles: ms.map((m) => m.role_code),
      permissions: await permissionsForMemberships(ms.map((m) => m.id)),
      timezone: complex.timezone,
    };
    next();
  } catch (e) { next(e); }
};
module.exports.clearComplexCache = () => complexCache.clear();
