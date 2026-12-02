'use strict';
/** Tasa de usura certificada (Superfinanciera) = tope del interés de mora. Catálogo de plataforma: la escribe el superadmin. */
const express = require('express');
const { z } = require('zod');
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { idParams } = require('../../core/crudRouter');
const { Forbidden, Conflict, Unprocessable } = require('../../core/errors');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created, noContent } = require('../../core/http');
const { UsuryRate } = require('../../models');

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const base = z.object({ validFrom: date, validTo: date, annualEffectiveRate: z.coerce.number().gt(0).lt(1000),
  rateType: z.string().max(40).default('consumer_ordinary'), resolution: z.string().max(100).nullable() }).strict();

class UsuryService extends BaseService {
  constructor() { super(UsuryRate, { tenant: false, filters: ['rateType'], sortFields: ['validFrom'], defaultSort: [['validFrom', 'DESC']] }); }
  async check(d, selfId) {
    if (d.validTo < d.validFrom) throw Unprocessable('validTo no puede ser anterior a validFrom');
    const clash = await UsuryRate.findOne({ where: { rateType: d.rateType, validFrom: { [Op.lte]: d.validTo }, validTo: { [Op.gte]: d.validFrom }, ...(selfId ? { id: { [Op.ne]: selfId } } : {}) } });
    if (clash) throw Conflict(`Se cruza con la tasa vigente ${clash.validFrom} → ${clash.validTo}`, 'RATE_OVERLAP');
  }
  async create(ctx, dto) { await this.check(dto); return super.create(ctx, dto); }
  async update(ctx, id, dto) { const cur = await this.findOrFail(ctx, id); await this.check({ ...cur.toJSON(), ...dto }, id); return super.update(ctx, id, dto); }
}
const svc = new UsuryService();
const platformOnly = (req, _res, next) => (req.ctx.isPlatformAdmin ? next() : next(Forbidden('Solo administradores de plataforma', 'PLATFORM_ADMIN_ONLY')));

const r = express.Router();
r.get('/', authorize('invoices.view'), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, { limit: 100, ...req.query }); return ok(rows, meta); }));
r.post('/', platformOnly, validate({ body: base }), route(async (req) => created(await svc.create(req.ctx, req.body))));
r.patch('/:id', platformOnly, validate({ params: idParams, body: base.partial() }), route(async (req) => ok(await svc.update(req.ctx, req.params.id, req.body))));
r.delete('/:id', platformOnly, validate({ params: idParams }), route(async (req) => { await svc.remove(req.ctx, req.params.id); return noContent(); }));
module.exports = r;
