'use strict';
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { addInterval } = require('../../core/dates');
const { localParts } = require('../../core/tz');
const { Conflict, NotFound, Unprocessable } = require('../../core/errors');
const assets = require('./assets.service');
const { MaintenancePlan, Asset, MaintenanceCategory, Provider, Employee, WorkOrder } = require('../../models');

const inc = [{ model: Asset, as: 'asset', attributes: ['id', 'code', 'name'] }, { model: MaintenanceCategory, as: 'category', attributes: ['id', 'code', 'name'] },
  { model: Provider, as: 'assignedProvider', attributes: ['id', 'legalName'] }, { model: Employee, as: 'assignedEmployee', attributes: ['id', 'employeeCode'] }];
const OPEN = ['draft', 'scheduled', 'assigned', 'in_progress', 'on_hold'];
const todayOf = (ctx) => localParts(new Date(), ctx.timezone || 'America/Bogota').date;

class PlansService extends BaseService {
  constructor() {
    super(MaintenancePlan, { searchFields: ['title'], filters: ['assetId', 'categoryId', 'isActive'], sortFields: ['nextDueDate', 'title', 'createdAt'], defaultSort: [['nextDueDate', 'ASC']], listInclude: inc, detailInclude: inc });
  }
  async check(ctx, d) {
    if (d.assetId && !(await Asset.count({ where: { id: d.assetId, complexId: ctx.complexId } }))) throw NotFound('Equipo');
    if (d.categoryId && !(await MaintenanceCategory.count({ where: { id: d.categoryId, complexId: ctx.complexId } }))) throw NotFound('Categoría');
    if (d.assignedEmployeeId && !(await Employee.count({ where: { id: d.assignedEmployeeId, complexId: ctx.complexId, employmentStatus: 'active' } }))) throw NotFound('Empleado activo');
    if (d.assignedProviderId && !(await Provider.count({ where: { id: d.assignedProviderId, complexId: ctx.complexId, status: 'active' } }))) throw Unprocessable('El proveedor no existe o no está activo');
  }
  async create(ctx, dto) {
    await this.check(ctx, dto);
    if (!dto.assetId && !dto.categoryId) throw Unprocessable('El plan debe asociarse a un equipo (assetId) o a una categoría (categoryId)');
    const startDate = dto.startDate || todayOf(ctx);
    const nextDueDate = dto.nextDueDate || (dto.lastDoneDate ? addInterval(dto.lastDoneDate, dto.intervalValue, dto.intervalUnit || 'month') : startDate);
    const row = await super.create(ctx, { ...dto, startDate, nextDueDate });
    await assets.refreshNextMaintenance(ctx, row.assetId);
    return row;
  }
  async update(ctx, id, dto) {
    const cur = await this.findOrFail(ctx, id);
    await this.check(ctx, dto);
    const next = { ...cur.toJSON(), ...dto };
    if (!next.assetId && !next.categoryId) throw Unprocessable('El plan debe tener equipo o categoría');
    const patch = { ...dto };
    if (!dto.nextDueDate && (dto.intervalValue || dto.intervalUnit || dto.lastDoneDate) && next.lastDoneDate) patch.nextDueDate = addInterval(next.lastDoneDate, next.intervalValue, next.intervalUnit);
    const row = await super.update(ctx, id, patch);
    await assets.refreshNextMaintenance(ctx, row.assetId);
    return row;
  }
  async remove(ctx, id) {
    const cur = await this.findOrFail(ctx, id);
    await super.remove(ctx, id);
    await assets.refreshNextMaintenance(ctx, cur.assetId);
  }
  /** Planes que vencen dentro de N días (o ya vencidos). */
  async due(ctx, days) {
    const limit = require('../../core/tz').addDays(todayOf(ctx), days);
    return MaintenancePlan.findAll({ where: { complexId: ctx.complexId, isActive: true, nextDueDate: { [Op.lte]: limit } }, include: inc, order: [['nextDueDate', 'ASC']] });
  }
  /** Genera la orden preventiva del plan (manual). El job usa la misma lógica. */
  async generate(ctx, id) {
    const plan = await this.findOrFail(ctx, id);
    if (!plan.isActive) throw Conflict('El plan está inactivo', 'PLAN_INACTIVE');
    if (await WorkOrder.count({ where: { maintenancePlanId: id, status: { [Op.in]: OPEN } } })) throw Conflict('El plan ya tiene una orden abierta', 'ALREADY_OPEN');
    return require('./workOrders.service').createFromPlan(ctx, plan);
  }
}
module.exports = new PlansService();
