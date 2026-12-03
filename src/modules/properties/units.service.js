'use strict';
const BaseService = require('../../core/BaseService');
const { NotFound, Unprocessable } = require('../../core/errors');
const { Unit, Building, Floor, UnitOwnership, UnitOccupancy, Person } = require('../../models');
const planLimits = require('../../core/planLimits');

const personAttrs = ['id', 'fullName', 'documentType', 'documentNumber', 'email', 'mobile'];

class UnitsService extends BaseService {
  constructor() {
    super(Unit, {
      searchFields: ['code', 'number', 'realEstateRegistration'],
      filters: ['buildingId', 'floorId', 'kind', 'occupancyStatus', 'isActive'],
      sortFields: ['code', 'coefficient', 'createdAt', 'occupancyStatus'],
      defaultSort: [['code', 'ASC']],
      listInclude: [{ model: Building, as: 'building', attributes: ['id', 'code', 'name'] }, { model: Floor, as: 'floor', attributes: ['id', 'levelNumber'] }],
    });
  }

  /** El plan limita los inmuebles de toda la empresa. */
  async create(ctx, dto) {
    await planLimits.assertWithin(ctx, 'units', 1);
    return super.create(ctx, dto);
  }

  /** Detalle enriquecido: torre/piso + propietarios y residentes vigentes. */
  async getById(ctx, id) {
    const unit = await this.findOrFail(ctx, id, { include: this.opts.listInclude });
    const [owners, residents] = await Promise.all([
      UnitOwnership.findAll({ where: { unitId: id, endDate: null }, include: [{ model: Person, as: 'person', attributes: personAttrs }], order: [['isPrimary', 'DESC']] }),
      UnitOccupancy.findAll({ where: { unitId: id, endDate: null }, include: [{ model: Person, as: 'person', attributes: personAttrs }] }),
    ]);
    return { ...unit.toJSON(), owners, residents };
  }

  ownershipHistory(ctx, unitId) {
    return this.findOrFail(ctx, unitId).then(() => UnitOwnership.findAll({
      where: { unitId, complexId: ctx.complexId },
      include: [{ model: Person, as: 'person', attributes: personAttrs }], order: [['startDate', 'DESC']] }));
  }

  /**
   * Traspaso o agregación de copropietario. Todo ocurre en la transacción de la petición:
   * si algo falla, no queda ningún propietario cerrado a medias.
   */
  async transferOwnership(ctx, unitId, dto) {
    await this.findOrFail(ctx, unitId);
    const person = await Person.findOne({ where: { id: dto.personId, complexId: ctx.complexId } });
    if (!person) throw NotFound('Persona');
    const startDate = dto.startDate || new Date().toISOString().slice(0, 10);

    if (dto.replaceCurrent) {
      await UnitOwnership.update({ endDate: startDate, isPrimary: false }, { where: { unitId, endDate: null, complexId: ctx.complexId } });
    } else {
      const current = await UnitOwnership.findAll({ where: { unitId, endDate: null, complexId: ctx.complexId } });
      const total = current.reduce((s, o) => s + Number(o.ownershipPercentage), 0) + dto.ownershipPercentage;
      if (total > 100) throw Unprocessable(`La suma de porcentajes de propiedad sería ${total}% (máximo 100%)`);
    }
    const hasPrimary = !dto.replaceCurrent && (await UnitOwnership.count({ where: { unitId, endDate: null, isPrimary: true } })) > 0;
    const row = await UnitOwnership.create({
      complexId: ctx.complexId, unitId, personId: dto.personId, ownershipPercentage: dto.ownershipPercentage,
      isPrimary: !hasPrimary, startDate, acquisitionType: dto.acquisitionType, deedNumber: dto.deedNumber,
      deedDate: dto.deedDate, notary: dto.notary, notes: dto.notes,
    });
    return row.reload({ include: [{ model: Person, as: 'person', attributes: personAttrs }] });
  }
}
module.exports = new UnitsService();
