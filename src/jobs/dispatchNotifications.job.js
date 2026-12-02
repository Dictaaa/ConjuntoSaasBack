'use strict';
const dispatcher = require('../integrations/messaging/dispatcher');
/** Cada minuto: entrega las notificaciones pendientes por email / WhatsApp / SMS / push (con reintentos). */
module.exports = { name: 'dispatchNotifications', everyMs: 60 * 1000, run: () => dispatcher.processPending({ limit: 200 }) };
