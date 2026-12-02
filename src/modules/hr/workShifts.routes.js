'use strict';
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { crudRouter } = require('../../core/crudRouter');
const { WorkShift } = require('../../models');

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Formato HH:MM');
const base = z.object({ code: z.string().trim().toUpperCase().min(1).max(20), name: z.string().trim().min(2).max(100), startTime: time, endTime: time, breakMinutes: z.coerce.number().int().min(0).max(240),
  isNight: z.boolean(), color: z.string().max(9).nullable(), isActive: z.boolean() }).strict();      // si endTime <= startTime el turno cruza la medianoche
const service = new BaseService(WorkShift, { searchFields: ['code', 'name'], filters: ['isActive', 'isNight'], sortFields: ['code', 'startTime'], defaultSort: [['startTime', 'ASC']] });
module.exports = crudRouter({ service, permission: 'shifts', schemas: { create: base.partial().required({ code: true, name: true, startTime: true, endTime: true }), update: base.partial(),
  query: z.object({ isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }) } });
