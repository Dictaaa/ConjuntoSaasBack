'use strict';
const { verifyAccess } = require('../modules/auth/token.service');
const repo = require('../modules/auth/auth.repository');
const TtlCache = require('../core/cache');
const { Unauthorized } = require('../core/errors');

const sessionCache = new TtlCache(15_000); // una sesión revocada deja de servir en <= 15 s

/** Valida el Bearer JWT y que la sesión siga vigente. Deja req.auth = { userId, sessionId }. */
module.exports = async (req, _res, next) => {
  try {
    const h = req.get('authorization') || '';
    if (!h.startsWith('Bearer ')) throw Unauthorized('Falta el token de acceso');
    const payload = verifyAccess(h.slice(7));
    const active = await sessionCache.wrap(`${payload.sid}:${payload.sub}`, () => repo.isSessionActive(payload.sid, payload.sub));
    if (!active) throw Unauthorized('Sesión no vigente', 'SESSION_REVOKED');
    req.auth = { userId: payload.sub, sessionId: payload.sid };
    next();
  } catch (e) { next(e); }
};
module.exports.clearSessionCache = () => sessionCache.clear();
