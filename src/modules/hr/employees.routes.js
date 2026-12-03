'use strict';
/** Empleados (versión mínima): lo necesario para asignarlos a órdenes de trabajo. Contratos, turnos y nómina quedan para el módulo de RR. HH. */
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { crudRouter } = require('../../core/crudRouter');
const { Unprocessable, NotFound } = require('../../core/errors');
const { Employee, Person, JobPosition, Provider } = require('../../models');

const E = Employee.rawAttributes;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const base = z.object({
  personId: z.string().uuid(), userId: z.string().uuid().nullable(), positionId: z.string().uuid().nullable(), supervisorEmployeeId: z.string().uuid().nullable(), providerId: z.string().uuid().nullable(),
  employeeCode: z.string().trim().min(1).max(30), employmentOrigin: z.enum(E.employmentOrigin.type.values), employmentStatus: z.enum(E.employmentStatus.type.values),
  hireDate: date.nullable(), terminationDate: date.nullable(), terminationReason: z.string().max(1000).nullable(), notes: z.string().max(2000).nullable(),
  // Seguridad social y pago (los revisa /hr/alerts)
  epsName: z.string().trim().max(100).nullable(), pensionFund: z.string().trim().max(100).nullable(), arlName: z.string().trim().max(100).nullable(),
  severanceFund: z.string().trim().max(100).nullable(), compensationFund: z.string().trim().max(100).nullable(),
  bankName: z.string().trim().max(100).nullable(), bankAccountType: z.enum(E.bankAccountType.type.values).nullable(), bankAccountNumber: z.string().trim().max(40).nullable(),
}).strict();

class EmployeesService extends BaseService {
  constructor() {
    super(Employee, { searchFields: ['employeeCode', '$person.full_name$'], filters: ['employmentStatus', 'employmentOrigin', 'positionId'], sortFields: ['employeeCode', 'hireDate', 'createdAt'], defaultSort: [['employeeCode', 'ASC']],
      listInclude: [{ model: Person, as: 'person', attributes: ['id', 'fullName', 'documentNumber', 'mobile'] }, { model: JobPosition, as: 'position', attributes: ['id', 'code', 'name'] }],
      detailInclude: [{ model: Person, as: 'person', attributes: ['id', 'fullName', 'documentNumber', 'mobile', 'email'] }, { model: JobPosition, as: 'position', attributes: ['id', 'code', 'name'] }] });
  }
  async check(ctx, d) {
    if (d.personId && !(await Person.count({ where: { id: d.personId, complexId: ctx.complexId } }))) throw NotFound('Persona');
    if (d.positionId && !(await JobPosition.count({ where: { id: d.positionId, complexId: ctx.complexId } }))) throw NotFound('Cargo');
    if (d.providerId && !(await Provider.count({ where: { id: d.providerId, complexId: ctx.complexId } }))) throw NotFound('Proveedor');
    if (d.employmentOrigin === 'outsourced' && !d.providerId) throw Unprocessable('Un empleado tercerizado requiere el proveedor (providerId)');
  }
  async create(ctx, dto) { await this.check(ctx, dto); return super.create(ctx, dto); }
  async update(ctx, id, dto) { const cur = await this.findOrFail(ctx, id); await this.check(ctx, { ...cur.toJSON(), ...dto }); return super.update(ctx, id, dto); }
}
module.exports = crudRouter({ service: new EmployeesService(), permission: 'employees', schemas: {
  create: base.partial().required({ personId: true, employeeCode: true }), update: base.partial().omit({ personId: true }),
  query: z.object({ employmentStatus: z.enum(E.employmentStatus.type.values).optional(), employmentOrigin: z.enum(E.employmentOrigin.type.values).optional(), positionId: z.string().uuid().optional() }) } });
