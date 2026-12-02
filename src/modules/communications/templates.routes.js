'use strict';
/** Plantillas de notificación. Las globales (de la plataforma) se leen; el conjunto crea las suyas y estas pisan a las globales. */
const express = require('express');
const { z } = require('zod');
const { Op } = require('sequelize');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { idParams } = require('../../core/crudRouter');
const { route, ok, created, noContent } = require('../../core/http');
const { NotFound } = require('../../core/errors');
const { render } = require('./notify');
const { NotificationTemplate } = require('../../models');

const T = NotificationTemplate.rawAttributes;
const base = z.object({ code: z.string().trim().min(2).max(80), channel: z.enum(T.channel.type.values), language: z.string().max(5), subject: z.string().max(255).nullable(),
  body: z.string().min(1).max(20000), variables: z.array(z.string()).max(50), isActive: z.boolean() }).strict();

const mineOnly = (ctx, id) => NotificationTemplate.findOne({ where: { id, complexId: ctx.complexId } }).then((t) => { if (!t) throw NotFound('Plantilla del conjunto'); return t; });
const r = express.Router();
r.get('/', authorize('settings.view'), route(async (req) => ok(await NotificationTemplate.findAll({ where: { complexId: { [Op.or]: [null, req.ctx.complexId] } }, order: [['code', 'ASC'], ['channel', 'ASC']] }))));
r.post('/', authorize('settings.update'), validate({ body: base.partial().required({ code: true, channel: true, body: true }) }), route(async (req) => created(await NotificationTemplate.create({ ...req.body, complexId: req.ctx.complexId }))));
r.patch('/:id', authorize('settings.update'), validate({ params: idParams, body: base.partial() }), route(async (req) => { const t = await mineOnly(req.ctx, req.params.id); await t.update(req.body); return ok(await t.reload()); }));
r.delete('/:id', authorize('settings.update'), validate({ params: idParams }), route(async (req) => { await (await mineOnly(req.ctx, req.params.id)).destroy(); return noContent(); }));
r.post('/preview', authorize('settings.view'), validate({ body: z.object({ subject: z.string().nullable().optional(), body: z.string().min(1), variables: z.record(z.any()).default({}) }).strict() }),
  route(async (req) => ok({ subject: req.body.subject ? render(req.body.subject, req.body.variables) : null, body: render(req.body.body, req.body.variables) })));
module.exports = r;
