'use strict';
/** Rutas del empleado que se montan ANTES del CRUD genérico de /employees: perfil, historial laboral, retiro y vacaciones. */
const express = require('express');
const { z } = require('zod');
const contracts = require('./contracts.service');
const cv = require('./contracts.validator');
const leaves = require('./leaves.service');
const { employeeOf, isHr } = require('../../core/selfEmployee');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');
const { NotFound, Forbidden } = require('../../core/errors');
const { Employee, Person, JobPosition, EmploymentContract, EmployeeHistoryEvent, Provider } = require('../../models');

const inc = [{ model: Person, as: 'person', attributes: ['id', 'fullName', 'documentNumber', 'email', 'mobile'] }, { model: JobPosition, as: 'position', attributes: ['id', 'code', 'name', 'category'] }, { model: Provider, as: 'provider', attributes: ['id', 'legalName'] }];
const canSeeSalary = (ctx) => isHr(ctx) || ctx.permissions.has('payroll.view');

async function profile(ctx, emp) {
  const j = emp.toJSON();
  const contract = await EmploymentContract.findOne({ where: { employeeId: emp.id, status: 'active' } });
  const c = contract ? contract.toJSON() : null;
  if (c && !canSeeSalary(ctx) && !(await employeeOf(ctx).then((m) => m && m.id === emp.id))) delete c.baseSalary;          // el salario solo lo ve nómina/RR. HH. o el propio empleado
  const out = { ...j, activeContract: c };
  if (isHr(ctx) || (await employeeOf(ctx).then((m) => m && m.id === emp.id))) {
    out.vacations = emp.hireDate ? await leaves.vacationSummary(ctx, emp) : null;
    out.history = await EmployeeHistoryEvent.findAll({ where: { employeeId: emp.id }, order: [['eventDate', 'DESC'], ['createdAt', 'DESC']], limit: 50 });
  }
  return out;
}
const load = async (ctx, id) => { const e = await Employee.findOne({ where: { id, complexId: ctx.complexId }, include: inc }); if (!e) throw NotFound('Empleado'); return e; };

const r = express.Router();
r.get('/me', route(async (req) => { const me = await employeeOf(req.ctx); if (!me) throw NotFound('Empleado'); return ok(await profile(req.ctx, await load(req.ctx, me.id))); }));
r.get('/:id/profile', authorize('employees.view'), validate({ params: idParams }), route(async (req) => {
  const emp = await load(req.ctx, req.params.id), me = await employeeOf(req.ctx);
  if (!isHr(req.ctx) && !req.ctx.permissions.has('payroll.view') && !(me && me.id === emp.id)) throw Forbidden('No tienes acceso al perfil de este empleado');
  return ok(await profile(req.ctx, emp));
}));
r.get('/:id/vacations', authorize('attendance.view'), validate({ params: idParams }), route(async (req) => {
  const emp = await load(req.ctx, req.params.id), me = await employeeOf(req.ctx);
  if (!isHr(req.ctx) && !(me && me.id === emp.id)) throw NotFound('Empleado');
  return ok(await leaves.vacationSummary(req.ctx, emp));
}));
r.post('/:id/vacations/compensate', authorize('employees.update'), validate({ params: idParams, body: z.object({ days: z.coerce.number().gt(0).max(15) }).strict() }), route(async (req) => ok(await leaves.compensate(req.ctx, req.params.id, req.body.days))));
r.get('/:id/history', authorize('employees.update'), validate({ params: idParams }), route(async (req) => { await load(req.ctx, req.params.id); return ok(await EmployeeHistoryEvent.findAll({ where: { employeeId: req.params.id }, order: [['eventDate', 'DESC'], ['createdAt', 'DESC']] })); }));
r.post('/:id/history', authorize('employees.update'), validate({ params: idParams, body: cv.event }), route(async (req) => { await load(req.ctx, req.params.id); return created(await contracts.event(req.ctx, req.params.id, req.body.eventType, req.body.eventDate, req.body.description)); }));
r.post('/:id/terminate', authorize('employees.update'), validate({ params: idParams, body: cv.terminate }), route(async (req) => ok(await contracts.terminateEmployee(req.ctx, req.params.id, req.body))));
module.exports = r;
