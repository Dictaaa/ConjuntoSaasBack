'use strict';
/** Administrador, consejo de administración, revisor fiscal y comité de convivencia (los cargos de la copropiedad). */
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { crudRouter } = require('../../core/crudRouter');
const { NotFound, Unprocessable } = require('../../core/errors');
const { GoverningBodyMember, Person, Assembly } = require('../../models');

const pos = z.enum(GoverningBodyMember.rawAttributes.position.type.values);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const base = z.object({ personId: z.string().uuid(), position: pos, startDate: date, endDate: date.nullable(), electedInAssemblyId: z.string().uuid().nullable(), isActive: z.boolean(), notes: z.string().max(2000).nullable() }).strict();

class Svc extends BaseService {
  constructor() {
    super(GoverningBodyMember, { filters: ['position', 'isActive'], sortFields: ['position', 'startDate'], defaultSort: [['position', 'ASC'], ['startDate', 'DESC']],
      listInclude: [{ model: Person, as: 'person', attributes: ['id', 'fullName', 'documentNumber'] }], detailInclude: [{ model: Person, as: 'person', attributes: ['id', 'fullName', 'documentNumber'] }] });
  }
  async check(ctx, d) {
    if (d.personId && !(await Person.count({ where: { id: d.personId, complexId: ctx.complexId } }))) throw NotFound('Persona');
    if (d.electedInAssemblyId && !(await Assembly.count({ where: { id: d.electedInAssemblyId, complexId: ctx.complexId } }))) throw NotFound('Asamblea');
    if (d.endDate && d.startDate && d.endDate < d.startDate) throw Unprocessable('endDate no puede ser anterior a startDate');
  }
  async create(ctx, dto) { await this.check(ctx, dto); return super.create(ctx, dto); }
  async update(ctx, id, dto) { const cur = await this.findOrFail(ctx, id); await this.check(ctx, { ...cur.toJSON(), ...dto }); return super.update(ctx, id, dto); }
}
module.exports = crudRouter({ service: new Svc(), permission: 'assemblies', schemas: { create: base.partial().required({ personId: true, position: true, startDate: true }), update: base.partial().omit({ personId: true }),
  query: z.object({ position: pos.optional(), isActive: z.enum(['true', 'false']).transform((x) => x === 'true').optional() }) } });
