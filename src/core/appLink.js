'use strict';
const env = require('../config/env');

/**
 * Enlace a una pantalla del front para correos y notificaciones. El front usa rutas con "#" (funciona en hosting
 * estático como GitHub Pages sin reglas de reescritura): https://habirah.com/#/reset-password?token=...
 * @param {string} path ruta del front, ej. '/reset-password'
 * @param {Record<string, string|number|boolean>} [query]
 */
function appLink(path, query) {
  const base = String(env.APP_URL || '').replace(/\/+$/, '');
  const qs = query ? new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString() : '';
  return `${base}/#/${String(path).replace(/^\/+/, '')}${qs ? `?${qs}` : ''}`;
}

module.exports = { appLink };
