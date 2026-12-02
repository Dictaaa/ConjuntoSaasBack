'use strict';
class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
module.exports = {
  AppError,
  BadRequest: (msg = 'Solicitud inválida', details) => new AppError(400, 'BAD_REQUEST', msg, details),
  Unauthorized: (msg = 'No autenticado', code = 'UNAUTHORIZED') => new AppError(401, code, msg),
  PaymentRequired: (msg = 'Suscripción inactiva') => new AppError(402, 'SUBSCRIPTION_INACTIVE', msg),
  Forbidden: (msg = 'No tienes permiso para esta acción', code = 'FORBIDDEN') => new AppError(403, code, msg),
  NotFound: (what = 'Recurso') => new AppError(404, 'NOT_FOUND', `${what} no encontrado`),
  Conflict: (msg = 'Conflicto con el estado actual', code = 'CONFLICT') => new AppError(409, code, msg),
  Unprocessable: (msg, details) => new AppError(422, 'UNPROCESSABLE', msg, details),
  Locked: (msg) => new AppError(423, 'ACCOUNT_LOCKED', msg),
};
