'use strict';
const express = require('express');
const { z } = require('zod');
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { employeeOf } = require('../../core/selfEmployee');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created, noContent } = require('../../core/http');
const { Conflict, Forbidden, NotFound } = require('../../core/errors');
const { fanOut } = require('../communications/notify');
const { EmployeeTask, Employee, Person } = require('../../models');

const T = EmployeeTask.rawAttributes, uuid = z.string().uuid();
const NONE = '00000000-0000-0000-0000-000000000000';
const isManager = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has('tasks.create');
const inc = [{ model: Employee, as: 'employee', attributes: ['id', 'employeeCode'], include: [{ model: Person, as: 'person', attributes: ['id', 'fullName'] }] }];

/** Tareas del día a día del personal (rondas, aseo, revisiones). El empleado ve y avanza solo las suyas. */
class TasksService extends BaseService {
  constructor() { super(EmployeeTask, { searchFields: ['title'], filters: ['employeeId', 'status', 'priority'], sortFields: ['dueAt', 'createdAt', 'priority'], defaultSort: [['dueAt', 'ASC NULLS LAST'], ['createdAt', 'DESC']], listInclude: inc, detailInclude: inc }); }
  async baseWhere(ctx) { if (isManager(ctx)) return {}; const me = await employeeOf(ctx); return { employeeId: me ? me.id : NONE }; }
  queryWhere(_c, q) { return q.overdue ? { status: { [Op.in]: ['pending', 'in_progress'] }, dueAt: { [Op.lt]: new Date() } } : {}; }
  async create(ctx, dto) {
    const emp = await Employee.findOne({ where: { id: dto.employeeId, complexId: ctx.complexId } });
    if (!emp) throw NotFound('Empleado');
    const row = await super.create(ctx, { ...dto, assignedBy: ctx.userId, status: 'pending' });
    await fanOut(ctx, { personIds: [emp.personId], type: 'maintenance', title: `Nueva tarea: ${row.title}`, body: dto.dueAt ? `Para: ${new Date(dto.dueAt).toISOString()}` : null, entityType: 'employee_tasks', entityId: row.id, channels: ['in_app', 'push'] });
    return row;
  }
  async update(ctx, id, dto) {
    const t = await this.findOrFail(ctx, id);
    if (!isManager(ctx)) {                                        // el empleado solo avanza el estado de su tarea
      if (Object.keys(dto).some((k) => k !== 'status') || !['in_progress', 'completed'].includes(dto.status)) throw Forbidden('Solo puedes marcar tu tarea como en curso o completada', 'STATUS_ONLY');
    }
    if (['completed', 'cancelled'].includes(t.status)) throw Conflict('La tarea ya está cerrada', 'NOT_OPEN');
    const patch = { ...dto };
    if (dto.status === 'completed') patch.completedAt = new Date();
    await t.update(patch);
    return this.getById(ctx, id);
  }
}
const svc = new TasksService();
const base = z.object({ employeeId: uuid, workOrderId: uuid.nullable(), title: z.string().trim().min(3).max(200), description: z.string().max(4000).nullable(), locationDescription: z.string().max(255).nullable(),
  priority: z.enum(T.priority.type.values), status: z.enum(T.status.type.values), dueAt: z.coerce.date().nullable(), recurrenceRule: z.string().max(255).nullable() }).strict();
const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), sort: z.string().optional(), search: z.string().max(100).optional(), employeeId: uuid.optional(),
  status: z.enum(T.status.type.values).optional(), priority: z.enum(T.priority.type.values).optional(), overdue: z.enum(['true', 'false']).transform((v) => v === 'true').optional() });

const r = express.Router();
r.get('/', authorize('tasks.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', authorize('tasks.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.post('/', authorize('tasks.create'), validate({ body: base.partial().required({ employeeId: true, title: true }) }), route(async (req) => created(await svc.create(req.ctx, req.body))));
r.patch('/:id', authorize('tasks.update'), validate({ params: idParams, body: base.partial() }), route(async (req) => ok(await svc.update(req.ctx, req.params.id, req.body))));
r.delete('/:id', authorize('tasks.delete'), validate({ params: idParams }), route(async (req) => { await svc.remove(req.ctx, req.params.id); return noContent(); }));
module.exports = r;
