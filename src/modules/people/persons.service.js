'use strict';
const BaseService = require('../../core/BaseService');
const { Person, UnitOwnership, UnitOccupancy, Unit } = require('../../models');

const unitInc = [{ model: Unit, as: 'unit', attributes: ['id', 'code'] }];

class PersonsService extends BaseService {
  constructor() {
    super(Person, {
      searchFields: ['fullName', 'documentNumber', 'email', 'mobile'],
      filters: ['documentType', 'personKind', 'isActive'],
      sortFields: ['fullName', 'documentNumber', 'createdAt'],
      defaultSort: [['fullName', 'ASC']],
    });
  }
  /** Detalle con sus viviendas vigentes (como propietario y como ocupante). */
  async getById(ctx, id) {
    const person = await this.findOrFail(ctx, id);
    const [ownerships, occupancies] = await Promise.all([
      UnitOwnership.findAll({ where: { personId: id, endDate: null }, include: unitInc }),
      UnitOccupancy.findAll({ where: { personId: id, endDate: null }, include: unitInc }),
    ]);
    return { ...person.toJSON(), ownerships, occupancies };
  }
}
module.exports = new PersonsService();
