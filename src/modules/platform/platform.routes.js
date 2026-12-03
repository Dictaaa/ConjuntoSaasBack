'use strict';
/**
 * /platform — consola del superadministrador del SaaS. No es de un conjunto: va sin X-Complex-Id ni RLS (authenticate +
 * platformOnly) y consulta con la conexión administrativa (platform.db.js).
 */
const express = require('express');
const { NotFound } = require('../../core/errors');

const r = express.Router();
r.use('/dashboard', require('./dashboard.routes'));
r.use('/companies', require('./companies.routes'));
r.use('/complexes', require('./complexes.routes'));
r.use('/subscriptions', require('./subscriptions.routes'));
r.use('/plans', require('./plans.routes').plans);
r.use('/features', require('./plans.routes').features);
r.use('/users', require('./users.routes'));
// Lo que no exista aquí no debe caer en las rutas de conjunto (pedirían X-Complex-Id).
r.use((_req, _res, next) => next(NotFound('Ruta')));

module.exports = r;
