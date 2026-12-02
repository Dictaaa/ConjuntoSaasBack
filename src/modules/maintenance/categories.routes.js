'use strict';
const express = require('express');
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { crudRouter } = require('../../core/crudRouter');
const { MaintenanceCategory } = require('../../models');

const base = z.object({ code: z.string().trim().toUpperCase().min(1).max(30), name: z.string().trim().min(2).max(120), description: z.string().max(2000).nullable(), isActive: z.boolean() }).strict();
const service = new BaseService(MaintenanceCategory, { searchFields: ['code', 'name'], filters: ['isActive'], sortFields: ['code', 'name'], defaultSort: [['name', 'ASC']] });
module.exports = crudRouter({ service, permission: 'maintenance', schemas: { create: base.partial().required({ code: true, name: true }), update: base.partial(), query: z.object({ isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }) } });
