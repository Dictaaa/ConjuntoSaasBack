'use strict';
const { AppError } = require('../core/errors');
const logger = require('../config/logger');

/** Traduce errores de Sequelize / PostgreSQL a respuestas HTTP coherentes. */
function normalize(err) {
  if (err instanceof AppError) return err;
  const pg = err.parent || err.original || err;
  const code = pg && pg.code;
  const map = {
    '23505': [409, 'DUPLICATE', 'Ya existe un registro con esos datos'],
    '23503': [409, 'FOREIGN_KEY', 'El registro referenciado no existe o tiene dependencias'],
    '23514': [422, 'CHECK_VIOLATION', 'Los datos no cumplen una regla de validación'],
    '23502': [422, 'NOT_NULL', 'Falta un dato obligatorio'],
    '23P01': [409, 'OVERLAP', 'Conflicto: el rango de fechas/horas se cruza con otro registro'],
    '42501': [403, 'RLS_DENIED', 'Operación no permitida para este conjunto'],
    '22P02': [400, 'BAD_FORMAT', 'Formato de dato inválido'],
    'P0001': [422, 'BUSINESS_RULE', pg && pg.message], // RAISE EXCEPTION de triggers/funciones (ej. asiento descuadrado)
  };
  if (code && map[code]) return new AppError(map[code][0], map[code][1], map[code][2], pg.constraint ? { constraint: pg.constraint } : undefined);
  if (err.name === 'SequelizeValidationError') {
    return new AppError(422, 'VALIDATION_ERROR', 'Datos inválidos', err.errors.map((e) => ({ field: e.path, message: e.message })));
  }
  if (err.type === 'entity.parse.failed') return new AppError(400, 'INVALID_JSON', 'JSON inválido');
  if (err.type === 'entity.too.large') return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Cuerpo demasiado grande');
  return null;
}

// eslint-disable-next-line no-unused-vars
module.exports = (err, req, res, _next) => {
  const e = normalize(err);
  if (!e) req.log ? req.log.error({ err }, 'unhandled error') : logger.error({ err }, 'unhandled error');
  const status = e ? e.status : 500;
  res.status(status).json({ error: {
    code: e ? e.code : 'INTERNAL_ERROR',
    message: e ? e.message : 'Error interno del servidor',
    ...(e && e.details ? { details: e.details } : {}),
    requestId: req.id,
  } });
};
