'use strict';
const BaseService = require('../../core/BaseService');
const { nextNumber } = require('../../core/numbering');
const { Conflict, NotFound } = require('../../core/errors');
const workOrders = require('./workOrders.service');
const { MaintenanceRequest, MaintenanceCategory, Asset, Unit, Building, CommonArea, Person, WorkOrder, PqrsRequest } = require('../../models');

const inc = [{ model: MaintenanceCategory, as: 'category', attributes: ['id', 'code', 'name'] }, { model: Asset, as: 'asset', attributes: ['id', 'code', 'name'] }, { model: Unit, as: 'unit', attributes: ['id', 'code'] },
  { model: Building, as: 'building', attributes: ['id', 'code', 'name'] }, { model: CommonArea, as: 'commonArea', attributes: ['id', 'code', 'name'] }, { model: Person, as: 'requestedByPerson', attributes: ['id', 'fullName'] },
  { model: WorkOrder, as: 'workOrders', attributes: ['id', 'orderNumber', 'status'], required: false }];

class RequestsService extends BaseService {
  constructor() {
    super(MaintenanceRequest, { searchFields: ['requestNumber', 'title'], filters: ['status', 'priority', 'categoryId', 'assetId', 'unitId'], sortFields: ['createdAt', 'priority', 'requestNumber', 'status'], defaultSort: [['createdAt', 'DESC']], listInclude: inc.slice(0, 3), detailInclude: inc });
  }
  async check(ctx, d) {
    const refs = [['categoryId', MaintenanceCategory, 'Categoría'], ['assetId', Asset, 'Equipo'], ['unitId', Unit, 'Vivienda'], ['buildingId', Building, 'Torre'], ['commonAreaId', CommonArea, 'Zona común'], ['requestedByPersonId', Person, 'Persona']];
    for (const [k, M, l] of refs) if (d[k] && !(await M.count({ where: { id: d[k], complexId: ctx.complexId } }))) throw NotFound(l);
  }
  async create(ctx, dto) {
    await this.check(ctx, dto);
    const row = await MaintenanceRequest.create({ ...dto, complexId: ctx.complexId, requestNumber: await nextNumber(ctx, 'maintenance_request'), requestedByPersonId: dto.requestedByPersonId || ctx.personId || null,
      priority: dto.priority || 'medium', status: 'open', reportedAt: new Date() });
    return this.getById(ctx, row.id);
  }
  async update(ctx, id, dto) {
    const r = await this.findOrFail(ctx, id);
    if (!['open', 'approved'].includes(r.status)) throw Conflict('Solo se edita una solicitud abierta o aprobada', 'NOT_EDITABLE');
    await this.check(ctx, dto);
    return super.update(ctx, id, dto);
  }
  async move(ctx, id, from, to, patch = {}) {
    const r = await this.findOrFail(ctx, id);
    if (!from.includes(r.status)) throw Conflict(`La solicitud está "${r.status}": no se puede pasar a "${to}"`, 'INVALID_TRANSITION');
    await r.update({ status: to, reviewedBy: ctx.userId, reviewedAt: new Date(), ...patch });
    return this.getById(ctx, id);
  }
  approve(ctx, id, { priority } = {}) { return this.move(ctx, id, ['open'], 'approved', priority ? { priority } : {}); }
  reject(ctx, id, reason) { return this.move(ctx, id, ['open', 'approved'], 'rejected', { rejectionReason: reason }); }
  cancel(ctx, id) { return this.move(ctx, id, ['open', 'approved'], 'cancelled'); }
  async convert(ctx, id, dto) {
    const r = await this.findOrFail(ctx, id);
    const workOrder = await workOrders.createFromRequest(ctx, r, dto);
    return { request: await this.getById(ctx, id), workOrder };
  }

  /** Un ticket PQRS (daño, reporte) se vuelve solicitud de mantenimiento ya aprobada y queda enlazado en ambos sentidos. */
  async createFromPqrs(ctx, ticketId, dto) {
    const pqrs = require('../pqrs/pqrs.service');
    const t = await PqrsRequest.findOne({ where: { id: ticketId, complexId: ctx.complexId } });
    if (!t) throw NotFound('Ticket');
    if (t.maintenanceRequestId) throw Conflict('El ticket ya tiene una solicitud de mantenimiento', 'ALREADY_LINKED');
    if (['closed', 'rejected'].includes(t.status)) throw Conflict('El ticket está cerrado', 'TICKET_CLOSED');
    await this.check(ctx, dto);
    const row = await MaintenanceRequest.create({ complexId: ctx.complexId, requestNumber: await nextNumber(ctx, 'maintenance_request'), title: dto.title || t.subject, description: t.description,
      priority: dto.priority || t.priority, categoryId: dto.categoryId || null, assetId: dto.assetId || null, buildingId: dto.buildingId || null, commonAreaId: dto.commonAreaId || null, unitId: t.unitId,
      locationDescription: dto.locationDescription || null, requestedByPersonId: t.requesterPersonId, pqrsRequestId: t.id, status: 'approved', reportedAt: new Date(), reviewedBy: ctx.userId, reviewedAt: new Date() });
    await t.update({ maintenanceRequestId: row.id });
    if (['new', 'in_review', 'reopened'].includes(t.status)) await pqrs.setStatus(ctx, t, 'in_progress', { notes: `Solicitud de mantenimiento ${row.requestNumber}` });
    await pqrs.tell(ctx, t, `Tu solicitud ${t.ticketNumber} pasó a mantenimiento`, `Creamos la solicitud ${row.requestNumber} para atenderla.`);
    return this.getById(ctx, row.id);
  }
}
module.exports = new RequestsService();
