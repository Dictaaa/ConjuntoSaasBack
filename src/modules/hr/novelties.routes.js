'use strict';
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { crudRouter } = require('../../core/crudRouter');
const { NotFound } = require('../../core/errors');
const { EmployeeNovelty, Employee, Person } = require('../../models');

const N = EmployeeNovelty.rawAttributes, uuid = z.string().uuid(), date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const base = z.object({ employeeId: uuid, noveltyType: z.enum(N.noveltyType.type.values), noveltyDate: date, description: z.string().trim().min(3).max(2000), affectsPayroll: z.boolean(),
  amount: z.coerce.number().min(0).max(1e11).nullable(), documentId: uuid.nullable() }).strict();
const inc = [{ model: Employee, as: 'employee', attributes: ['id', 'employeeCode'], include: [{ model: Person, as: 'person', attributes: ['id', 'fullName'] }] }];

/** Novedades laborales (llamados de atención, felicitaciones, accidentes). Informativas: la nómina NO las descuenta sola. */
class Svc extends BaseService {
  constructor() { super(EmployeeNovelty, { searchFields: ['description'], filters: ['employeeId', 'noveltyType', 'affectsPayroll'], sortFields: ['noveltyDate', 'createdAt'], defaultSort: [['noveltyDate', 'DESC']], listInclude: inc, detailInclude: inc }); }
  async create(ctx, dto) {
    if (!(await Employee.count({ where: { id: dto.employeeId, complexId: ctx.complexId } }))) throw NotFound('Empleado');
    return super.create(ctx, { ...dto, reportedBy: ctx.userId });
  }
}
module.exports = crudRouter({ service: new Svc(), permission: 'employees', schemas: { create: base.partial().required({ employeeId: true, noveltyType: true, noveltyDate: true, description: true }), update: base.partial().omit({ employeeId: true }),
  query: z.object({ employeeId: uuid.optional(), noveltyType: z.enum(N.noveltyType.type.values).optional(), affectsPayroll: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }) } });
