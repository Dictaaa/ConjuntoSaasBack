'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./interest.service');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok } = require('../../core/http');

const body = z.object({
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),     // por defecto: hoy (zona horaria del conjunto)
  unitId: z.string().uuid().optional(),
  dryRun: z.boolean().default(true),                            // por defecto solo simula; false = genera facturas de intereses
  dueDays: z.coerce.number().int().min(0).max(90).default(10),
}).strict();

const r = express.Router();
r.post('/calculate', authorize('invoices.create'), validate({ body }), route(async (req) => ok(await svc.calculate(req.ctx, req.body))));
module.exports = r;
