'use strict';
const svc = require('./auth.service');
const { ok, noContent } = require('../../core/http');

const meta = (req) => ({ ip: req.ip, userAgent: req.get('user-agent') });

module.exports = {
  login: async (req) => ok(await svc.login(req.body, meta(req))),
  refresh: async (req) => ok(await svc.refresh(req.body.refreshToken, meta(req))),
  logout: async (req) => { await svc.logout(req.body.refreshToken); return noContent(); },
  logoutAll: async (req) => { await require('./auth.repository').revokeAllSessions(req.auth.userId); return noContent(); },
  me: async (req) => ok(await svc.me(req.auth.userId)),
  changePassword: async (req) => { await svc.changePassword(req.auth.userId, req.auth.sessionId, req.body); return noContent(); },
  forgotPassword: async (req) => { await svc.forgotPassword(req.body.email); return ok({ message: 'Si el correo existe, recibirás instrucciones.' }); },
  resetPassword: async (req) => { await svc.resetPassword(req.body); return noContent(); },
  mfaSetup: async (req) => ok(await svc.mfaSetup(req.auth.userId)),
  mfaEnable: async (req) => { await svc.mfaEnable(req.auth.userId, req.body.code); return noContent(); },
  mfaDisable: async (req) => { await svc.mfaDisable(req.auth.userId, req.body); return noContent(); },
};
