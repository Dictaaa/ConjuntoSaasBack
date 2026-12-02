'use strict';
/** Resuelve a QUIÉN llega un comunicado: personas propietarias/ocupantes según torre, piso, vivienda, rol o lista manual. */
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../../models');

const q = (sql, r) => sequelize.query(sql, { replacements: r, type: QueryTypes.SELECT });
const col = (rows) => rows.map((r) => r.person_id);

/** Propietarios vigentes + ocupantes vigentes que reciben notificaciones, de un conjunto de viviendas. */
const personsOfUnits = async (complexId, unitIds) => (unitIds.length ? col(await q(
  `SELECT person_id FROM unit_ownerships WHERE complex_id = :c AND unit_id IN (:u) AND end_date IS NULL AND deleted_at IS NULL
   UNION SELECT person_id FROM unit_occupancies WHERE complex_id = :c AND unit_id IN (:u) AND end_date IS NULL AND deleted_at IS NULL AND receives_notifications`,
  { c: complexId, u: unitIds })) : []);

async function resolvePersonIds(ctx, audienceType, targets = []) {
  const c = ctx.complexId, ids = new Set();
  if (audienceType === 'all') {
    const rows = await q(`SELECT person_id FROM unit_ownerships WHERE complex_id = :c AND end_date IS NULL AND deleted_at IS NULL
                          UNION SELECT person_id FROM unit_occupancies WHERE complex_id = :c AND end_date IS NULL AND deleted_at IS NULL AND receives_notifications`, { c });
    col(rows).forEach((x) => ids.add(x));
  } else {
    const by = (t) => targets.filter((x) => x.targetType === t);
    const buildings = by('building').map((x) => x.buildingId), floors = by('floor').map((x) => x.floorId), units = by('unit').map((x) => x.unitId);
    let unitIds = [...units];
    if (buildings.length) unitIds.push(...(await q(
      `WITH RECURSIVE b AS (SELECT id FROM buildings WHERE complex_id = :c AND id IN (:b) AND deleted_at IS NULL
                            UNION SELECT x.id FROM buildings x JOIN b ON x.parent_id = b.id WHERE x.deleted_at IS NULL)
       SELECT id AS person_id FROM units WHERE complex_id = :c AND deleted_at IS NULL AND building_id IN (SELECT id FROM b)`, { c, b: buildings })).map((r) => r.person_id));
    if (floors.length) unitIds.push(...(await q(`SELECT id AS person_id FROM units WHERE complex_id = :c AND deleted_at IS NULL AND floor_id IN (:f)`, { c, f: floors })).map((r) => r.person_id));
    (await personsOfUnits(c, [...new Set(unitIds)])).forEach((x) => ids.add(x));
    const roles = by('role').map((x) => x.roleId);
    if (roles.length) col(await q(`SELECT DISTINCT person_id FROM memberships WHERE complex_id = :c AND role_id IN (:r) AND person_id IS NOT NULL AND status = 'active' AND deleted_at IS NULL`, { c, r: roles })).forEach((x) => ids.add(x));
    by('custom').forEach((x) => ids.add(x.personId));
  }
  if (!ids.size) return [];
  return col(await q(`SELECT id AS person_id FROM persons WHERE complex_id = :c AND id IN (:p) AND is_active AND deleted_at IS NULL`, { c, p: [...ids] }));
}
module.exports = { resolvePersonIds, personsOfUnits };
