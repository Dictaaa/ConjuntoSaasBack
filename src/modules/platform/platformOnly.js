'use strict';
const repo = require('../auth/auth.repository');
const { Forbidden } = require('../../core/errors');

/** Después de authenticate: solo superadministradores con la cuenta activa. Deja req.platform = { userId }. */
module.exports = async (req, _res, next) => {
  try {
    const user = await repo.findUserById(req.auth.userId);
    if (!user || user.status !== 'active') throw Forbidden('Cuenta deshabilitada', 'ACCOUNT_INACTIVE');
    if (!user.is_platform_admin) throw Forbidden('Solo administradores de plataforma', 'PLATFORM_ADMIN_ONLY');
    req.platform = { userId: user.id };
    next();
  } catch (e) { next(e); }
};
