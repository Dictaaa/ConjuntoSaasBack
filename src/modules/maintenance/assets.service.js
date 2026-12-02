'use strict';
const { QueryTypes } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { randomToken } = require('../../core/crypto');
const { Conflict, NotFound } = require('../../core/errors');
const { sequelize, Asset, MaintenanceCategory, MaintenancePlan, Building, CommonArea, Provider, Contract, WorkOrder } = require('../../models');

const inc = [{ model: MaintenanceCategory, as: 'category', attributes: ['id', 'code', 'name'] }, { model: Building, as: 'building', attributes: ['id', 'code', 'name'] },
  { model: CommonArea, as: 'commonArea', attributes: ['id', 'code', 'name'] }, { model: Provider, as: 'provider', attributes: ['id', 'legalName', 'status'] }];
const OPEN = ['draft', 'scheduled', 'assigned', 'in_progress', 'on_hold'];

class AssetsService extends BaseService {
  constructor() {
    super(Asset, { searchFields: ['code', 'name', 'serialNumber', 'brand'], filters: ['categoryId', 'buildingId', 'commonAreaId', 'providerId', 'status'], sortFields: ['code', 'name', 'nextMaintenanceDate', 'status'],
      defaultSort: [['code', 'ASC']], listInclude: inc, detailInclude: [...inc, { model: MaintenancePlan, as: 'maintenancePlans', required: false }] });
  }
  /** Las referencias (categoría, torre, zona, proveedor, contrato) deben pertenecer al mismo conjunto. */
  async check(ctx, d) {
    const refs = [['categoryId', MaintenanceCategory, 'Categoría'], ['buildingId', Building, 'Torre'], ['commonAreaId', CommonArea, 'Zona común'], ['providerId', Provider, 'Proveedor'], ['contractId', Contract, 'Contrato']];
    for (const [k, M, label] of refs) if (d[k] && !(await M.count({ where: { id: d[k], complexId: ctx.complexId } }))) throw NotFound(label);
  }
  async create(ctx, dto) { await this.check(ctx, dto); return super.create(ctx, { ...dto, qrCode: randomToken(9) }); }
  async update(ctx, id, dto) { await this.findOrFail(ctx, id); await this.check(ctx, dto); return super.update(ctx, id, dto); }
  async remove(ctx, id) {
    await this.findOrFail(ctx, id);
    if (await WorkOrder.count({ where: { assetId: id, status: OPEN } })) throw Conflict('El equipo tiene órdenes de trabajo abiertas', 'HAS_OPEN_WORK_ORDERS');
    return super.remove(ctx, id);
  }
  async byQr(ctx, code) {
    const a = await Asset.findOne({ where: { complexId: ctx.complexId, qrCode: code }, include: inc });
    if (!a) throw NotFound('Equipo');
    return a;
  }
  /** Próximo mantenimiento del equipo = la fecha más próxima entre sus planes activos. */
  async refreshNextMaintenance(ctx, assetId) {
    if (!assetId) return;
    const [r] = await sequelize.query(`SELECT min(next_due_date)::text AS d FROM maintenance_plans WHERE asset_id = :a AND is_active AND deleted_at IS NULL`, { replacements: { a: assetId }, type: QueryTypes.SELECT });
    await Asset.update({ nextMaintenanceDate: r.d || null }, { where: { id: assetId } });
  }
  /** Historial de intervenciones con costos (vista v_asset_intervention_history). */
  async history(ctx, id) {
    await this.findOrFail(ctx, id);
    const rows = await sequelize.query(`SELECT * FROM v_asset_intervention_history WHERE asset_id = :a ORDER BY completed_at DESC NULLS FIRST, order_number DESC`, { replacements: { a: id }, type: QueryTypes.SELECT });
    const done = rows.filter((r) => r.completed_at);
    return { interventions: rows, summary: { total: rows.length, completed: done.length, totalCost: done.reduce((s, r) => s + Number(r.final_cost || 0), 0).toFixed(2),
      preventive: rows.filter((r) => r.order_type === 'preventive').length, corrective: rows.filter((r) => ['corrective', 'emergency'].includes(r.order_type)).length } };
  }
}
module.exports = new AssetsService();
