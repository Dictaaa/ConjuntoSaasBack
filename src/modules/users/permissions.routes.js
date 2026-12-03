'use strict';
/** GET /permissions: catálogo de permisos que administra un conjunto, con lo que el usuario actual puede conceder. */
const express = require('express');
const { Op } = require('sequelize');
const authorize = require('../../middlewares/authorize');
const { route, ok } = require('../../core/http');
const { Permission } = require('../../models');
const { HIDDEN_MODULES, canAssign } = require('./access');

const r = express.Router();
r.get('/', authorize('roles.view', 'users.view'), route(async (req) => {
  const rows = await Permission.findAll({ where: { module: { [Op.notIn]: HIDDEN_MODULES } }, order: [['module', 'ASC'], ['action', 'ASC']] });
  const data = rows.map((p) => ({ code: p.code, module: p.module, action: p.action, description: p.description, assignable: canAssign(req.ctx, p.code) }));
  return ok(data, { page: 1, limit: data.length, total: data.length, pages: 1 });
}));
module.exports = r;
