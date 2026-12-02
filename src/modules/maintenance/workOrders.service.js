'use strict';
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { nextNumber } = require('../../core/numbering');
const { toCents, fromCents } = require('../../core/money');
const { addInterval } = require('../../core/dates');
const { localParts, zonedToUtc, addDays } = require('../../core/tz');
const { AppError, Conflict, NotFound, Forbidden, Unprocessable } = require('../../core/errors');
const { fanOut } = require('../communications/notify');
const assets = require('./assets.service');
const { sequelize, WorkOrder, WorkOrderAssignment, WorkOrderTask, WorkOrderCost, Asset, MaintenanceCategory, MaintenancePlan, MaintenanceRequest, Employee, Person, Provider, ProviderRating,
  Expense, ExpenseCategory, Unit, CommonArea, PqrsRequest, PqrsComment } = require('../../models');

const OPEN = ['draft', 'scheduled', 'assigned', 'in_progress', 'on_hold'];
const NONE = '00000000-0000-0000-0000-000000000000';
const E = (s, c, m, d) => new AppError(s, c, m, d);
const isManager = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has('work_orders.assign');
const todayOf = (ctx) => localParts(new Date(), ctx.timezone || 'America/Bogota').date;
const descOf = (t) => (typeof t === 'string' ? t : t.description);

/** Máquina de estados de la orden. */
const T = {
  draft: ['scheduled', 'assigned', 'cancelled'], scheduled: ['assigned', 'in_progress', 'on_hold', 'cancelled'], assigned: ['scheduled', 'in_progress', 'on_hold', 'cancelled'],
  in_progress: ['on_hold', 'completed', 'cancelled'], on_hold: ['assigned', 'in_progress', 'cancelled'], completed: ['verified', 'in_progress'], verified: [], cancelled: [],
};
const assignedTo = (personId) => sequelize.literal(`"WorkOrder"."id" IN (SELECT woa.work_order_id FROM work_order_assignments woa JOIN employees e ON e.id = woa.employee_id
  WHERE e.person_id = ${sequelize.escape(personId || NONE)} AND woa.deleted_at IS NULL AND e.deleted_at IS NULL)`);

const detail = [
  { model: Asset, as: 'asset', attributes: ['id', 'code', 'name', 'status'] }, { model: MaintenanceCategory, as: 'category', attributes: ['id', 'code', 'name'] },
  { model: Unit, as: 'unit', attributes: ['id', 'code'] }, { model: CommonArea, as: 'commonArea', attributes: ['id', 'code', 'name'] },
  { model: Provider, as: 'assignedProvider', attributes: ['id', 'legalName', 'status'] }, { model: MaintenanceRequest, as: 'maintenanceRequest', attributes: ['id', 'requestNumber', 'pqrsRequestId'] },
  { model: WorkOrderAssignment, as: 'workOrderAssignments', required: false, include: [{ model: Employee, as: 'employee', attributes: ['id', 'employeeCode'], include: [{ model: Person, as: 'person', attributes: ['id', 'fullName'] }] }] },
  { model: WorkOrderTask, as: 'workOrderTasks', required: false }, { model: WorkOrderCost, as: 'workOrderCosts', required: false },
];

class WorkOrdersService extends BaseService {
  constructor() {
    super(WorkOrder, {
      searchFields: ['orderNumber', 'title'], filters: ['status', 'priority', 'orderType', 'assetId', 'categoryId', 'unitId', 'assignedProviderId'],
      sortFields: ['createdAt', 'scheduledStartAt', 'priority', 'orderNumber', 'status'], defaultSort: [['createdAt', 'DESC']],
      listInclude: [{ model: Asset, as: 'asset', attributes: ['id', 'code', 'name'] }, { model: MaintenanceCategory, as: 'category', attributes: ['id', 'code', 'name'] }], detailInclude: detail,
    });
  }
  /** El técnico (empleado) solo ve las órdenes donde está asignado; la administración ve todas. */
  baseWhere(ctx) { return isManager(ctx) ? {} : { [Op.and]: [assignedTo(ctx.personId)] }; }
  queryWhere(ctx, q) {
    const tz = ctx.timezone || 'America/Bogota', and = [];
    if (q.overdue) and.push({ status: { [Op.in]: OPEN }, scheduledEndAt: { [Op.lt]: new Date() } });
    if (q.mine) and.push(assignedTo(ctx.personId));
    if (q.from) and.push({ scheduledStartAt: { [Op.gte]: zonedToUtc(q.from, '00:00', tz) } });
    if (q.to) and.push({ scheduledStartAt: { [Op.lt]: zonedToUtc(addDays(q.to, 1), '00:00', tz) } });
    return and.length ? { [Op.and]: and } : {};
  }
  present(ctx, row) {
    const j = row.toJSON ? row.toJSON() : row;
    const tasks = j.workOrderTasks || [];
    j.progress = { tasksDone: tasks.filter((t) => t.isCompleted).length, tasksTotal: tasks.length };
    j.isOverdue = OPEN.includes(j.status) && !!j.scheduledEndAt && new Date(j.scheduledEndAt) < new Date();
    j.overBudget = j.budgetAmount != null && j.finalCost != null && toCents(j.finalCost) > toCents(j.budgetAmount);
    if (!isManager(ctx)) for (const k of ['workOrderCosts', 'budgetAmount', 'estimatedCost', 'finalCost', 'expenseId', 'overBudget']) delete j[k];   // el técnico no ve costos
    return j;
  }
  async list(ctx, q) { const r = await super.list(ctx, q); return { rows: r.rows.map((x) => this.present(ctx, x)), meta: r.meta }; }
  async getById(ctx, id) {
    const row = await this.findOrFail(ctx, id, { include: detail });
    const j = this.present(ctx, row);
    j.workOrderTasks && j.workOrderTasks.sort((a, b) => a.sortOrder - b.sortOrder);
    return j;
  }

  async check(ctx, d) {
    const refs = [['assetId', Asset, 'Equipo'], ['categoryId', MaintenanceCategory, 'Categoría'], ['unitId', Unit, 'Vivienda'], ['commonAreaId', CommonArea, 'Zona común']];
    for (const [k, M, l] of refs) if (d[k] && !(await M.count({ where: { id: d[k], complexId: ctx.complexId } }))) throw NotFound(l);
    if (d.assignedProviderId) await this.providerOk(ctx, d.assignedProviderId);
  }
  async providerOk(ctx, id) {
    const p = await Provider.findOne({ where: { id, complexId: ctx.complexId } });
    if (!p) throw NotFound('Proveedor');
    if (p.status !== 'active') throw E(422, 'PROVIDER_NOT_ACTIVE', `El proveedor está "${p.status}" y no se le pueden asignar órdenes`);
  }
  async employeesOk(ctx, assignees) {
    const ids = [...new Set(assignees.map((a) => a.employeeId))];
    if (!ids.length) return [];
    const emps = await Employee.findAll({ where: { id: ids, complexId: ctx.complexId } });
    if (emps.length !== ids.length) throw NotFound('Empleado');
    const bad = emps.find((e) => e.employmentStatus !== 'active');
    if (bad) throw E(422, 'EMPLOYEE_NOT_ACTIVE', `El empleado ${bad.employeeCode} no está activo`);
    return emps;
  }
  setAssignees(ctx, id, assignees) {
    const list = assignees.map((a, i) => ({ complexId: ctx.complexId, workOrderId: id, employeeId: a.employeeId, role: a.role }));
    if (list.length && !list.some((a) => a.role === 'lead')) list[0].role = 'lead';
    return WorkOrderAssignment.bulkCreate(list);
  }
  async notifyAssignees(ctx, wo, emps) {
    const personIds = emps.map((e) => e.personId).filter(Boolean);
    if (personIds.length) await fanOut(ctx, { personIds, type: 'maintenance', title: `Se te asignó la orden ${wo.orderNumber}`, body: wo.title, data: { workOrderId: wo.id }, entityType: 'work_orders', entityId: wo.id, channels: ['in_app', 'push'] });
  }

  /** Crea orden + tareas + asignaciones. El estado inicial sale de lo que traiga (asignada / programada / borrador). */
  async build(ctx, data, tasks = [], assignees = []) {
    await this.check(ctx, data);
    if (data.assetId && !data.categoryId) data.categoryId = (await Asset.findByPk(data.assetId)).categoryId;
    const emps = await this.employeesOk(ctx, assignees);
    const status = assignees.length || data.assignedProviderId ? 'assigned' : data.scheduledStartAt ? 'scheduled' : 'draft';
    const wo = await WorkOrder.create({ ...data, complexId: ctx.complexId, orderNumber: await nextNumber(ctx, 'work_order'), status });
    if (tasks.length) await WorkOrderTask.bulkCreate(tasks.map((t, i) => ({ complexId: ctx.complexId, workOrderId: wo.id, description: descOf(t), sortOrder: i })));
    if (assignees.length) { await this.setAssignees(ctx, wo.id, assignees); await this.notifyAssignees(ctx, wo, emps); }
    return wo;
  }
  async create(ctx, dto) {
    const { tasks, assignees, ...data } = dto;
    const wo = await this.build(ctx, { orderType: 'corrective', priority: 'medium', ...data }, tasks, assignees);
    return this.getById(ctx, wo.id);
  }
  async update(ctx, id, dto) {
    const wo = await this.findOrFail(ctx, id);
    if (!OPEN.includes(wo.status)) throw Conflict('Solo se edita una orden abierta', 'NOT_EDITABLE');
    await this.check(ctx, dto);
    await wo.update(dto);
    return this.getById(ctx, id);
  }
  async remove(ctx, id) {
    const wo = await this.findOrFail(ctx, id);
    if (wo.status !== 'draft') throw Conflict('Solo se elimina una orden en borrador; use cancelar', 'NOT_DRAFT');
    return super.remove(ctx, id);
  }

  /** Solicitud aprobada → orden de trabajo. */
  async createFromRequest(ctx, request, dto = {}) {
    if (request.status !== 'approved') throw Conflict('Solo se convierte una solicitud aprobada', 'NOT_APPROVED');
    const { tasks, assignees, ...over } = dto;
    const data = { title: request.title, description: request.description, priority: request.priority, orderType: request.priority === 'emergency' ? 'emergency' : 'corrective', assetId: request.assetId, categoryId: request.categoryId,
      unitId: request.unitId, commonAreaId: request.commonAreaId, locationDescription: request.locationDescription, maintenanceRequestId: request.id, ...over };
    const wo = await this.build(ctx, data, tasks, assignees);
    await request.update({ status: 'converted' });
    return this.getById(ctx, wo.id);
  }
  /** Plan preventivo → orden programada para la fecha de vencimiento (08:00 hora local). */
  async createFromPlan(ctx, plan) {
    const tz = ctx.timezone || 'America/Bogota', start = zonedToUtc(plan.nextDueDate, '08:00', tz);
    const data = { title: plan.title, description: plan.description, orderType: 'preventive', priority: plan.priority, assetId: plan.assetId, categoryId: plan.categoryId, maintenancePlanId: plan.id,
      scheduledStartAt: start, scheduledEndAt: plan.estimatedDurationMinutes ? new Date(+start + plan.estimatedDurationMinutes * 60000) : null, estimatedCost: plan.estimatedCost, assignedProviderId: plan.assignedProviderId };
    const wo = await this.build(ctx, data, plan.checklist || [], plan.assignedEmployeeId ? [{ employeeId: plan.assignedEmployeeId, role: 'lead' }] : []);
    return this.getById(ctx, wo.id);
  }

  async setStatus(wo, status, patch = {}) {
    if (!T[wo.status].includes(status)) throw Conflict(`No se puede pasar de "${wo.status}" a "${status}"`, 'INVALID_TRANSITION');
    await wo.update({ status, ...patch });
  }
  /** Staff, o técnico asignado a la orden (los demás ni la ven: findOrFail ya los filtra). */
  async operable(ctx, id) { return this.findOrFail(ctx, id); }

  async assign(ctx, id, dto) {
    const wo = await this.findOrFail(ctx, id);
    if (!OPEN.includes(wo.status)) throw Conflict('La orden ya no admite cambios de asignación', 'NOT_EDITABLE');
    if (dto.providerId) await this.providerOk(ctx, dto.providerId);
    let emps = [];
    if (dto.assignees) {
      emps = await this.employeesOk(ctx, dto.assignees);
      await WorkOrderAssignment.destroy({ where: { workOrderId: id }, force: true });   // UNIQUE(orden, empleado): se reemplaza físicamente
      await this.setAssignees(ctx, id, dto.assignees);
    }
    if (dto.providerId !== undefined) await wo.update({ assignedProviderId: dto.providerId });
    const has = (await WorkOrderAssignment.count({ where: { workOrderId: id } })) > 0 || !!wo.assignedProviderId;
    if (has && ['draft', 'scheduled'].includes(wo.status)) await this.setStatus(wo, 'assigned');
    await this.notifyAssignees(ctx, wo, emps);
    return this.getById(ctx, id);
  }
  async schedule(ctx, id, dto) {
    const wo = await this.findOrFail(ctx, id);
    if (!OPEN.includes(wo.status) || wo.status === 'in_progress') throw Conflict('No se puede reprogramar en este estado', 'NOT_EDITABLE');
    await wo.update({ scheduledStartAt: dto.scheduledStartAt, scheduledEndAt: dto.scheduledEndAt ?? null });
    if (wo.status === 'draft') await this.setStatus(wo, 'scheduled');
    return this.getById(ctx, id);
  }

  async start(ctx, id) {
    const wo = await this.operable(ctx, id);
    if (wo.status === 'draft') throw E(409, 'NOT_ASSIGNED', 'La orden está en borrador: asígnela o prográmela primero');
    await this.setStatus(wo, 'in_progress', { startedAt: wo.startedAt || new Date() });
    if (wo.assetId && ['corrective', 'emergency'].includes(wo.orderType)) await Asset.update({ status: 'under_maintenance' }, { where: { id: wo.assetId, status: 'operational' } });
    return this.getById(ctx, id);
  }
  async pause(ctx, id, reason) {
    const wo = await this.operable(ctx, id);
    await this.setStatus(wo, 'on_hold', { description: `${wo.description || ''}\n[Pausa ${todayOf(ctx)}] ${reason}`.trim() });
    return this.getById(ctx, id);
  }
  async resume(ctx, id) { const wo = await this.operable(ctx, id); await this.setStatus(wo, 'in_progress'); return this.getById(ctx, id); }

  async complete(ctx, id, dto) {
    const wo = await this.operable(ctx, id);
    if (wo.status !== 'in_progress') throw Conflict(`La orden está "${wo.status}"; solo se completa una orden en curso`, 'INVALID_TRANSITION');
    const pending = await WorkOrderTask.findAll({ where: { workOrderId: id, isCompleted: false }, attributes: ['description'] });
    if (pending.length && !(dto.acceptPendingTasks && isManager(ctx))) throw E(422, 'TASKS_PENDING', `Faltan ${pending.length} tarea(s) por completar`, pending.map((t) => ({ field: 'task', message: t.description })));
    await this.setStatus(wo, 'completed', { completedAt: new Date(), ...(dto.completionNotes ? { completionNotes: dto.completionNotes } : {}) });
    await this.afterComplete(ctx, wo);
    return this.getById(ctx, id);
  }
  /** Efectos de completar: estado del equipo, ciclo del plan preventivo y aviso a quien reportó. */
  async afterComplete(ctx, wo) {
    const today = todayOf(ctx);
    if (wo.assetId) {
      await Asset.update({ lastMaintenanceDate: today }, { where: { id: wo.assetId } });
      const stillBroken = await WorkOrder.count({ where: { assetId: wo.assetId, status: 'in_progress', orderType: { [Op.in]: ['corrective', 'emergency'] }, id: { [Op.ne]: wo.id } } });
      if (!stillBroken) await Asset.update({ status: 'operational' }, { where: { id: wo.assetId, status: 'under_maintenance' } });
    }
    if (wo.maintenancePlanId) {
      const plan = await MaintenancePlan.findByPk(wo.maintenancePlanId);
      if (plan) { await plan.update({ lastDoneDate: today, nextDueDate: addInterval(today, plan.intervalValue, plan.intervalUnit) }); await assets.refreshNextMaintenance(ctx, plan.assetId); }
    }
    await this.notifyRequester(ctx, wo);
  }
  /** Cierra el ciclo con quien reportó: comentario público en su ticket PQRS + notificación. */
  async notifyRequester(ctx, wo) {
    if (!wo.maintenanceRequestId) return;
    const req = await MaintenanceRequest.findByPk(wo.maintenanceRequestId);
    if (!req) return;
    const pqrs = req.pqrsRequestId ? await PqrsRequest.findByPk(req.pqrsRequestId) : null;
    if (pqrs) await PqrsComment.create({ complexId: ctx.complexId, requestId: pqrs.id, authorUserId: ctx.userId || null, isInternal: false, body: `La orden de trabajo ${wo.orderNumber} ("${wo.title}") fue completada. La administración la verificará.` });
    const personId = pqrs ? pqrs.requesterPersonId : req.requestedByPersonId;
    if (personId) await fanOut(ctx, { personIds: [personId], type: 'maintenance', title: 'Tu reporte fue atendido', body: `Se completó la orden ${wo.orderNumber}: ${wo.title}`, data: { workOrderId: wo.id },
      entityType: 'work_orders', entityId: wo.id, channels: ['in_app', 'email'] });
  }
  async rework(ctx, id, reason) {
    const wo = await this.findOrFail(ctx, id);
    await this.setStatus(wo, 'in_progress', { completedAt: null, description: `${wo.description || ''}\n[Reproceso ${todayOf(ctx)}] ${reason}`.trim() });
    if (wo.assetId && ['corrective', 'emergency'].includes(wo.orderType)) await Asset.update({ status: 'under_maintenance' }, { where: { id: wo.assetId, status: 'operational' } });
    return this.getById(ctx, id);
  }
  async verify(ctx, id, dto) {
    const wo = await this.findOrFail(ctx, id);
    await this.setStatus(wo, 'verified', { verifiedBy: ctx.userId, verifiedAt: new Date(), ...(dto.satisfactionRating ? { satisfactionRating: dto.satisfactionRating } : {}),
      ...(dto.notes ? { completionNotes: `${wo.completionNotes || ''}\n[Verificación] ${dto.notes}`.trim() } : {}) });
    if (wo.assignedProviderId && dto.satisfactionRating) await ProviderRating.create({ complexId: ctx.complexId, providerId: wo.assignedProviderId, workOrderId: id, ratedBy: ctx.userId, rating: dto.satisfactionRating, comment: dto.notes || null });
    if (wo.maintenanceRequestId) await MaintenanceRequest.update({ status: 'closed' }, { where: { id: wo.maintenanceRequestId } });
    return this.getById(ctx, id);
  }
  async cancel(ctx, id, { reason, advancePlan }) {
    const wo = await this.findOrFail(ctx, id);
    await this.setStatus(wo, 'cancelled', { completionNotes: `Cancelada: ${reason}` });
    if (wo.assetId) {
      const busy = await WorkOrder.count({ where: { assetId: wo.assetId, status: 'in_progress', orderType: { [Op.in]: ['corrective', 'emergency'] }, id: { [Op.ne]: id } } });
      if (!busy) await Asset.update({ status: 'operational' }, { where: { id: wo.assetId, status: 'under_maintenance' } });
    }
    if (wo.maintenanceRequestId) await MaintenanceRequest.update({ status: 'approved' }, { where: { id: wo.maintenanceRequestId, status: 'converted' } });   // vuelve a quedar pendiente de convertir
    if (advancePlan && wo.maintenancePlanId) {                                   // saltar este ciclo del plan para que no se regenere la orden
      const plan = await MaintenancePlan.findByPk(wo.maintenancePlanId);
      if (plan) { await plan.update({ nextDueDate: addInterval(plan.nextDueDate > todayOf(ctx) ? plan.nextDueDate : todayOf(ctx), plan.intervalValue, plan.intervalUnit) }); await assets.refreshNextMaintenance(ctx, plan.assetId); }
    }
    return this.getById(ctx, id);
  }

  // ---- tareas y costos ----
  async addTask(ctx, id, { description }) {
    const wo = await this.findOrFail(ctx, id);
    if (!OPEN.includes(wo.status)) throw Conflict('La orden ya no admite tareas', 'NOT_EDITABLE');
    await WorkOrderTask.create({ complexId: ctx.complexId, workOrderId: id, description, sortOrder: await WorkOrderTask.count({ where: { workOrderId: id } }) });
    return this.getById(ctx, id);
  }
  async toggleTask(ctx, id, taskId, { isCompleted }) {
    const wo = await this.operable(ctx, id);
    if (!['assigned', 'scheduled', 'in_progress', 'on_hold'].includes(wo.status)) throw Conflict('La orden no admite cambios de tareas en este estado', 'NOT_EDITABLE');
    const t = await WorkOrderTask.findOne({ where: { id: taskId, workOrderId: id } });
    if (!t) throw NotFound('Tarea');
    await t.update({ isCompleted, completedAt: isCompleted ? new Date() : null, completedBy: isCompleted ? ctx.userId : null });
    return this.getById(ctx, id);
  }
  async removeTask(ctx, id, taskId) {
    const wo = await this.findOrFail(ctx, id);
    if (!OPEN.includes(wo.status)) throw Conflict('La orden ya no admite tareas', 'NOT_EDITABLE');
    const t = await WorkOrderTask.findOne({ where: { id: taskId, workOrderId: id } });
    if (!t) throw NotFound('Tarea');
    await t.destroy();
    return this.getById(ctx, id);
  }
  async addCost(ctx, id, dto) {
    const wo = await this.findOrFail(ctx, id);
    if (['verified', 'cancelled'].includes(wo.status)) throw Conflict('La orden está cerrada: no admite costos', 'NOT_EDITABLE');
    if (dto.providerId) await this.providerOk(ctx, dto.providerId);
    await WorkOrderCost.create({ ...dto, complexId: ctx.complexId, workOrderId: id });
    return this.getById(ctx, id);           // final_cost lo recalcula un trigger de la BD
  }
  async removeCost(ctx, id, costId) {
    const wo = await this.findOrFail(ctx, id);
    if (['verified', 'cancelled'].includes(wo.status)) throw Conflict('La orden está cerrada: no admite cambios de costos', 'NOT_EDITABLE');
    const c = await WorkOrderCost.findOne({ where: { id: costId, workOrderId: id } });
    if (!c) throw NotFound('Costo');
    await c.destroy();
    return this.getById(ctx, id);
  }
  /** Genera el gasto (borrador) en finanzas con el costo final de la orden. */
  async createExpense(ctx, id) {
    const wo = await this.findOrFail(ctx, id);
    if (!['completed', 'verified'].includes(wo.status)) throw Conflict('Solo se genera el gasto de una orden completada', 'NOT_COMPLETED');
    if (wo.expenseId) throw Conflict('La orden ya tiene un gasto asociado', 'HAS_EXPENSE');
    if (!(toCents(wo.finalCost) > 0)) throw Unprocessable('La orden no tiene costos registrados');
    const cat = await ExpenseCategory.findOne({ where: { complexId: ctx.complexId, code: 'MANT' } });
    const exp = await Expense.create({ complexId: ctx.complexId, expenseNumber: await nextNumber(ctx, 'expense'), expenseCategoryId: cat ? cat.id : null, providerId: wo.assignedProviderId, workOrderId: wo.id,
      description: `Mantenimiento ${wo.orderNumber}: ${wo.title}`.slice(0, 500), subtotal: wo.finalCost, status: 'draft' });
    await wo.update({ expenseId: exp.id });
    return { workOrder: await this.getById(ctx, id), expense: { id: exp.id, expenseNumber: exp.expenseNumber, subtotal: exp.subtotal, status: exp.status } };
  }
}
module.exports = new WorkOrdersService();
