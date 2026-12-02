'use strict';
const { Forbidden } = require('../core/errors');

/**
 * authorize('invoices.void')             -> exige ese permiso
 * authorize('a.view', 'b.view')          -> basta UNO de ellos
 * Los superadministradores de plataforma pasan siempre.
 */
module.exports = (...codes) => (req, _res, next) => {
  const ctx = req.ctx;
  if (!ctx) return next(Forbidden('Sin contexto de conjunto'));
  if (ctx.isPlatformAdmin || codes.some((c) => ctx.permissions.has(c))) return next();
  return next(Forbidden(`Permiso requerido: ${codes.join(' o ')}`, 'PERMISSION_DENIED'));
};
