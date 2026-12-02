'use strict';
const { AccessEvent, AccessAlert } = require('../../models');

/** Registra un evento en el historial de accesos (tabla particionada por mes). */
const logEvent = (ctx, d) => AccessEvent.create({
  complexId: ctx.complexId, registeredBy: ctx.userId || null, occurredAt: new Date(),
  result: 'granted', method: 'manual', ...d,
});

/** Crea una alerta de portería (visitante vetado, autorización vencida, pánico...). */
const raiseAlert = (ctx, d) => AccessAlert.create({ complexId: ctx.complexId, severity: 'medium', status: 'open', triggeredAt: new Date(), ...d });

module.exports = { logEvent, raiseAlert };
