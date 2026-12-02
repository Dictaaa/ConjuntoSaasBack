'use strict';
const express = require('express');
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created, noContent } = require('../../core/http');
const { NotFound, Unprocessable } = require('../../core/errors');
const { sequelize, PqrsCategory } = require('../../models');
const { QueryTypes } = require('sequelize');

const base = z.object({ parentId: z.string().uuid().nullable(), code: z.string().trim().toUpperCase().min(1).max(30), name: z.string().trim().min(1).max(150),
  defaultSlaHours: z.coerce.number().int().min(1).max(8760).nullable(), defaultAssigneeUserId: z.string().uuid().nullable(), isActive: z.boolean() }).strict();
const svc = new BaseService(PqrsCategory, { searchFields: ['code', 'name'], filters: ['isActive', 'parentId'], sortFields: ['code', 'name'], defaultSort: [['name', 'ASC']] });
const query = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), search: z.string().max(100).optional(),
  isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional() });

/** El responsable por defecto debe tener membresía activa en el conjunto. */
async function checkAssignee(ctx, userId) {
  if (!userId) return;
  const [m] = await sequelize.query(`SELECT 1 FROM memberships WHERE user_id = :u AND status = 'active' AND deleted_at IS NULL AND (complex_id = :c OR (complex_id IS NULL AND company_id = :co))`,
    { replacements: { u: userId, c: ctx.complexId, co: ctx.companyId }, type: QueryTypes.SELECT });
  if (!m) throw Unprocessable('El usuario no pertenece a este conjunto');
}
const r = express.Router();
r.get('/', authorize('pqrs.view'), validate({ query }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, { limit: 100, ...req.query }); return ok(rows, meta); }));
r.post('/', authorize('pqrs.assign'), validate({ body: base.partial().required({ code: true, name: true }) }), route(async (req) => { await checkAssignee(req.ctx, req.body.defaultAssigneeUserId); return created(await svc.create(req.ctx, req.body)); }));
r.patch('/:id', authorize('pqrs.assign'), validate({ params: idParams, body: base.partial() }), route(async (req) => { await checkAssignee(req.ctx, req.body.defaultAssigneeUserId); return ok(await svc.update(req.ctx, req.params.id, req.body)); }));
r.delete('/:id', authorize('pqrs.assign'), validate({ params: idParams }), route(async (req) => { await svc.remove(req.ctx, req.params.id); return noContent(); }));
module.exports = r;
