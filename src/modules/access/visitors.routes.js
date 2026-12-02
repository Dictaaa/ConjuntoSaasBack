'use strict';
/**
 * Directorio de visitantes (solo personal de portería/administración) y lista negra.
 *  - Consultar / crear / editar: permiso visitors.check_in   (los residentes NO ven el directorio completo)
 *  - Bloquear / desbloquear:      permiso access.update
 */
const express = require('express');
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');
const { Conflict } = require('../../core/errors');
const { Visitor } = require('../../models');

const docType = z.enum(Visitor.rawAttributes.documentType.type.values);
const base = z.object({
  documentType: docType, documentNumber: z.string().trim().min(3).max(30), fullName: z.string().trim().min(2).max(200),
  phone: z.string().trim().max(30).nullable(), email: z.string().email().max(254).nullable(), companyName: z.string().trim().max(150).nullable(),
  photoUrl: z.string().url().max(500).nullable(),
}).strict();
const query = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(),
  sort: z.string().optional(), search: z.string().max(100).optional(), isBlocked: z.enum(['true', 'false']).transform((v) => v === 'true').optional() });

const svc = new BaseService(Visitor, { searchFields: ['fullName', 'documentNumber', 'companyName'], filters: ['isBlocked'],
  sortFields: ['fullName', 'visitCount', 'lastVisitAt', 'createdAt'], defaultSort: [['fullName', 'ASC']] });
const staff = authorize('visitors.check_in');

const r = express.Router();
r.get('/', staff, validate({ query }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', staff, validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.post('/', staff, validate({ body: base.partial().required({ documentNumber: true, fullName: true }) }), route(async (req) => created(await svc.create(req.ctx, req.body))));
r.patch('/:id', staff, validate({ params: idParams, body: base.partial() }), route(async (req) => ok(await svc.update(req.ctx, req.params.id, req.body))));

// Lista negra: un visitante bloqueado no puede ingresar ni ser preautorizado
r.post('/:id/block', authorize('access.update'), validate({ params: idParams,
  body: z.object({ reason: z.string().trim().min(5).max(500), until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() }).strict() }),
  route(async (req) => {
    const v = await svc.findOrFail(req.ctx, req.params.id);
    if (v.isBlocked) throw Conflict('El visitante ya está bloqueado');
    await v.update({ isBlocked: true, blockedReason: req.body.reason, blockedUntil: req.body.until || null, blockedBy: req.ctx.userId });
    return ok(await v.reload());
  }));
r.post('/:id/unblock', authorize('access.update'), validate({ params: idParams }), route(async (req) => {
  const v = await svc.findOrFail(req.ctx, req.params.id);
  await v.update({ isBlocked: false, blockedReason: null, blockedUntil: null, blockedBy: null });
  return ok(await v.reload());
}));
module.exports = r;
