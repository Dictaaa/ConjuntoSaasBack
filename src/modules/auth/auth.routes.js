'use strict';
const express = require('express');
const c = require('./auth.controller');
const v = require('./auth.validator');
const validate = require('../../middlewares/validate');
const authenticate = require('../../middlewares/authenticate');
const { authLimiter } = require('../../middlewares/rateLimit');
const { route } = require('../../core/http');

const r = express.Router();
// Públicas
r.post('/login', authLimiter, validate({ body: v.login }), route(c.login));
r.post('/refresh', authLimiter, validate({ body: v.refresh }), route(c.refresh));
r.post('/logout', validate({ body: v.logout }), route(c.logout));
r.post('/forgot-password', authLimiter, validate({ body: v.forgotPassword }), route(c.forgotPassword));
r.post('/reset-password', authLimiter, validate({ body: v.resetPassword }), route(c.resetPassword));
// Autenticadas
r.get('/me', authenticate, route(c.me));
r.post('/logout-all', authenticate, route(c.logoutAll));
r.post('/change-password', authenticate, validate({ body: v.changePassword }), route(c.changePassword));
r.post('/mfa/setup', authenticate, route(c.mfaSetup));
r.post('/mfa/enable', authenticate, validate({ body: v.mfaEnable }), route(c.mfaEnable));
r.post('/mfa/disable', authenticate, validate({ body: v.mfaDisable }), route(c.mfaDisable));
module.exports = r;
