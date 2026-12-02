'use strict';
const rateLimit = require('express-rate-limit');
const body = (code, message) => ({ error: { code, message } });
module.exports = {
  globalLimiter: rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false, skip: () => process.env.NODE_ENV === 'test', message: body('RATE_LIMITED', 'Demasiadas solicitudes') }),
  authLimiter: rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, skip: () => process.env.NODE_ENV === 'test', message: body('RATE_LIMITED', 'Demasiados intentos, espera un minuto') }),
};
