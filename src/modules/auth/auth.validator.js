'use strict';
const { z } = require('zod');

const password = z.string().min(10, 'Mínimo 10 caracteres').max(128)
  .regex(/[a-z]/, 'Debe incluir minúsculas').regex(/[A-Z]/, 'Debe incluir mayúsculas').regex(/\d/, 'Debe incluir números');

module.exports = {
  login: z.object({ email: z.string().email().max(254), password: z.string().min(1).max(128), mfaCode: z.string().regex(/^\d{6}$/).optional() }),
  refresh: z.object({ refreshToken: z.string().min(20).max(200) }),
  logout: z.object({ refreshToken: z.string().min(20).max(200) }),
  changePassword: z.object({ currentPassword: z.string().min(1), newPassword: password }),
  forgotPassword: z.object({ email: z.string().email() }),
  resetPassword: z.object({ token: z.string().min(20).max(200), newPassword: password }),
  mfaEnable: z.object({ code: z.string().regex(/^\d{6}$/) }),
  mfaDisable: z.object({ password: z.string().min(1), code: z.string().regex(/^\d{6}$/) }),
};
