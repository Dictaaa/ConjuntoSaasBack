'use strict';
const { Op } = require('sequelize');
const { liveSql } = require('../core/subscription');
const { adminQuery } = require('../config/database');
const { runInTenant } = require('../core/transaction');
const { localParts } = require('../core/tz');
const logger = require('../config/logger');

/** Crea la orden preventiva de los planes cuya fecha (menos los días de aviso) ya llegó y que no tengan orden abierta. */
async function generateForComplex(ctx, { today } = {}) {
  const { sequelize, MaintenancePlan, WorkOrder } = require('../models');
  const wos = require('../modules/maintenance/workOrders.service');
  const day = today || localParts(new Date(), ctx.timezone || 'America/Bogota').date;
  const plans = await MaintenancePlan.findAll({ where: { complexId: ctx.complexId, isActive: true,
    [Op.and]: [sequelize.literal(`("MaintenancePlan"."next_due_date" - "MaintenancePlan"."advance_notice_days") <= ${sequelize.escape(day)}::date`)] }, order: [['nextDueDate', 'ASC']] });
  const created = [];
  for (const p of plans) {
    if (await WorkOrder.count({ where: { maintenancePlanId: p.id, status: { [Op.in]: ['draft', 'scheduled', 'assigned', 'in_progress', 'on_hold'] } } })) continue;
    created.push((await wos.createFromPlan(ctx, p)).orderNumber);
  }
  return { evaluated: plans.length, created };
}
/** Contexto de sistema: el job actúa por la plataforma, no por un usuario. */
const runForComplex = (c, opts = {}) => {
  const ctx = { complexId: c.id, companyId: c.company_id, userId: null, isPlatformAdmin: true, permissions: new Set(), timezone: c.timezone };
  return runInTenant(ctx, () => generateForComplex(ctx, opts));
};
async function run() {
  const rows = await adminQuery(`SELECT c.id, c.company_id, c.timezone FROM complexes c WHERE c.deleted_at IS NULL AND c.status = 'active'
      AND EXISTS (SELECT 1 FROM maintenance_plans p WHERE p.complex_id = c.id AND p.is_active AND p.deleted_at IS NULL)
      AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.company_id = c.company_id AND s.deleted_at IS NULL AND ${liveSql('s')})`);
  for (const c of rows) { try { await runForComplex(c); } catch (err) { logger.error({ err, complexId: c.id }, 'preventive generation failed'); } }
}
module.exports = { name: 'generatePreventiveOrders', everyMs: 6 * 60 * 60 * 1000, run, runForComplex };
