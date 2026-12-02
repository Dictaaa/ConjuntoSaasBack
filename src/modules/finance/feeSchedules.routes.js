'use strict';
const express = require('express');
const { z } = require('zod');
const { Op, QueryTypes } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { crudRouter, idParams } = require('../../core/crudRouter');
const { toCents, fromCents } = require('../../core/money');
const { NotFound, Conflict, Unprocessable } = require('../../core/errors');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok } = require('../../core/http');
const { amountCents, REQUIRED_FIELD } = require('./feeCalculator');
const { sequelize, FeeSchedule, FeeConcept, Unit, Assembly } = require('../../models');

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const money = z.coerce.number().min(0).max(1e13);
const base = z.object({
  feeConceptId: z.string().uuid(), name: z.string().trim().min(1).max(150),
  unitKind: z.enum(Unit.rawAttributes.kind.type.values).nullable(), buildingId: z.string().uuid().nullable(),
  validFrom: date, validTo: date.nullable(),
  amount: money.nullable(), totalAmount: money.nullable(), amountPerM2: money.nullable(),
  installmentsCount: z.coerce.number().int().min(1).max(120).nullable(),
  approvedInAssemblyId: z.string().uuid().nullable(), notes: z.string().max(2000).nullable(),
}).strict();

class FeeSchedulesService extends BaseService {
  constructor() {
    super(FeeSchedule, { searchFields: ['name'], filters: ['feeConceptId', 'unitKind', 'buildingId'], sortFields: ['validFrom', 'name', 'createdAt'],
      defaultSort: [['validFrom', 'DESC']], listInclude: [{ model: FeeConcept, as: 'feeConcept', attributes: ['id', 'code', 'name', 'calculationMethod'] }] });
  }
  /** Reglas: el método del concepto exige su campo de valor y no pueden cruzarse vigencias del mismo concepto/alcance. */
  async validate(ctx, d, selfId = null) {
    const concept = await FeeConcept.findOne({ where: { id: d.feeConceptId, complexId: ctx.complexId } });
    if (!concept) throw NotFound('Concepto de cobro');
    const need = REQUIRED_FIELD[concept.calculationMethod];
    if (need && !(Number(d[need]) > 0)) throw Unprocessable(`El concepto "${concept.name}" se calcula "${concept.calculationMethod}": "${need}" debe ser mayor que 0`);
    if (d.validTo && d.validTo < d.validFrom) throw Unprocessable('validTo no puede ser anterior a validFrom');
    if (d.approvedInAssemblyId && !(await Assembly.count({ where: { id: d.approvedInAssemblyId, complexId: ctx.complexId } }))) throw NotFound('Asamblea');   // la asamblea que la aprobó es de este conjunto
    const overlap = await FeeSchedule.findOne({ where: {
      complexId: ctx.complexId, feeConceptId: d.feeConceptId, unitKind: d.unitKind ?? null, buildingId: d.buildingId ?? null,
      ...(selfId ? { id: { [Op.ne]: selfId } } : {}),
      validFrom: { [Op.lte]: d.validTo || '9999-12-31' }, [Op.or]: [{ validTo: null }, { validTo: { [Op.gte]: d.validFrom } }] } });
    if (overlap) throw Conflict(`La vigencia se cruza con la tarifa "${overlap.name}" (${overlap.validFrom} → ${overlap.validTo || 'sin fin'})`, 'SCHEDULE_OVERLAP');
    return concept;
  }
  async create(ctx, dto) { await this.validate(ctx, dto); return super.create(ctx, dto); }
  async update(ctx, id, dto) {
    const cur = await this.findOrFail(ctx, id);
    await this.validate(ctx, { ...cur.toJSON(), ...dto }, id);
    return super.update(ctx, id, dto);
  }

  /** Vista previa: cuánto pagaría cada vivienda y advertencias (p. ej. coeficientes que no suman 100%). */
  async preview(ctx, id) {
    const s = await this.findOrFail(ctx, id);
    const concept = await FeeConcept.findOne({ where: { id: s.feeConceptId } });
    const where = { complexId: ctx.complexId, isActive: true, ...(s.unitKind ? { kind: s.unitKind } : {}), ...(s.buildingId ? { buildingId: s.buildingId } : {}) };
    const units = await Unit.findAll({ where, order: [['code', 'ASC']] });
    const warnings = []; let total = 0;
    const items = units.map((u) => {
      const cents = amountCents(concept, s, u); total += cents;
      if (cents <= 0) warnings.push(`${u.code}: valor cero (revisa coeficiente/área)`);
      return { unitId: u.id, code: u.code, coefficient: u.coefficient, amount: fromCents(cents) };
    });
    let coefficientSum = null;
    if (concept.calculationMethod === 'by_coefficient' && !s.unitKind && !s.buildingId) {
      const [r] = await sequelize.query(`SELECT total_coefficient FROM v_complex_coefficient_totals WHERE complex_id = :c`, { replacements: { c: ctx.complexId }, type: QueryTypes.SELECT });
      coefficientSum = r ? Number(r.total_coefficient) : 0;
      if (Math.abs(coefficientSum - 100) > 0.0001) warnings.push(`Los coeficientes suman ${coefficientSum}% (deben sumar 100%): el recaudo no cuadrará con el presupuesto`);
    }
    const expected = concept.calculationMethod === 'by_coefficient' ? toCents(s.totalAmount) : null;
    return { schedule: s, concept: { id: concept.id, code: concept.code, method: concept.calculationMethod },
      totals: { units: units.length, monthlyBilled: fromCents(total), expectedTotal: expected === null ? null : fromCents(expected), coefficientSum }, warnings, items };
  }
}
const service = new FeeSchedulesService();
const r = express.Router();
r.get('/:id/preview', authorize('invoices.view'), validate({ params: idParams }), route(async (req) => ok(await service.preview(req.ctx, req.params.id))));
r.use('/', crudRouter({ service, permission: 'invoices', schemas: {
  create: base.partial().required({ feeConceptId: true, name: true, validFrom: true }), update: base.partial(),
  query: z.object({ feeConceptId: z.string().uuid().optional(), unitKind: base.shape.unitKind.unwrap().optional(), buildingId: z.string().uuid().optional() }) } }));
module.exports = r;
