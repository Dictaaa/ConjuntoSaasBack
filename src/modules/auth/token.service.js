'use strict';
const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const { Unauthorized } = require('../../core/errors');

const signAccess = (userId, sessionId) =>
  jwt.sign({ sub: userId, sid: sessionId }, env.JWT_ACCESS_SECRET, { algorithm: 'HS256', expiresIn: env.JWT_ACCESS_TTL });

function verifyAccess(token) {
  try { return jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }); }
  catch (e) { throw Unauthorized(e.name === 'TokenExpiredError' ? 'Token expirado' : 'Token inválido', e.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN'); }
}
module.exports = { signAccess, verifyAccess };
