'use strict';
const { Op } = require('sequelize');
const { UnitOwnership, UnitOccupancy } = require('../models');

const NONE = ['00000000-0000-0000-0000-000000000000'];

/**
 * Alcance por vivienda: el personal (con el permiso `staffPermission`) ve todo el conjunto;
 * un residente/propietario solo ve las viviendas donde es propietario u ocupante vigente.
 * Devuelve null (sin restricción) o un arreglo de unitIds.
 */
async function ownUnitIds(ctx, staffPermission) {
  if (ctx.isPlatformAdmin || ctx.permissions.has(staffPermission)) return null;
  if (!ctx.personId) return NONE;
  const [own, occ] = await Promise.all([
    UnitOwnership.findAll({ where: { personId: ctx.personId, endDate: null, complexId: ctx.complexId }, attributes: ['unitId'] }),
    UnitOccupancy.findAll({ where: { personId: ctx.personId, endDate: null, complexId: ctx.complexId }, attributes: ['unitId'] }),
  ]);
  const ids = [...new Set([...own, ...occ].map((r) => r.unitId))];
  return ids.length ? ids : NONE;
}
const unitWhere = async (ctx, staffPermission) => {
  const ids = await ownUnitIds(ctx, staffPermission);
  return ids ? { unitId: { [Op.in]: ids } } : {};
};
module.exports = { ownUnitIds, unitWhere };
