'use strict';
/**
 * Lo del usuario en el conjunto activo. GET /me/units: viviendas donde es propietario u ocupante vigente, con lo que puede
 * hacer en cada una. Responde como un listado ({ data, meta }) para que el front lo use en sus selectores.
 */
const express = require('express');
const { z } = require('zod');
const validate = require('../../middlewares/validate');
const { route, ok } = require('../../core/http');
const { Unit, Building, UnitOwnership, UnitOccupancy } = require('../../models');

const unitInc = { model: Unit, as: 'unit', attributes: ['id', 'code', 'number', 'kind', 'coefficient', 'isActive'], include: [{ model: Building, as: 'building', attributes: ['id', 'code', 'name'] }] };
const query = z.object({ role: z.enum(['owner', 'occupant']).optional(), search: z.string().max(100).optional() }).passthrough();

/** Une propiedad y ocupación por vivienda. El propietario puede todo; el ocupante, lo que diga su registro. */
function merge(owns, occs) {
  const out = new Map();
  const base = (u) => ({ id: u.id, code: u.code, number: u.number, kind: u.kind, coefficient: u.coefficient, building: u.building || null,
    isOwner: false, residentType: null, canAuthorizeVisits: false, canMakeReservations: false, canReceivePackages: false });
  for (const o of owns) {
    if (!o.unit || !o.unit.isActive) continue;
    out.set(o.unitId, { ...base(o.unit), isOwner: true, canAuthorizeVisits: true, canMakeReservations: true, canReceivePackages: true });
  }
  for (const o of occs) {
    if (!o.unit || !o.unit.isActive) continue;
    const cur = out.get(o.unitId) || base(o.unit);
    out.set(o.unitId, { ...cur, residentType: o.residentType,
      canAuthorizeVisits: cur.canAuthorizeVisits || o.canAuthorizeVisits !== false,
      canMakeReservations: cur.canMakeReservations || o.canMakeReservations !== false,
      canReceivePackages: cur.canReceivePackages || o.canReceivePackages !== false });
  }
  return [...out.values()].sort((a, b) => String(a.code).localeCompare(String(b.code), 'es', { numeric: true }));
}

const r = express.Router();
r.get('/units', validate({ query }), route(async (req) => {
  const { ctx } = req;
  if (!ctx.personId) return ok([], { page: 1, limit: 0, total: 0, pages: 0 });
  const where = { complexId: ctx.complexId, personId: ctx.personId, endDate: null };
  const [owns, occs] = await Promise.all([
    req.query.role === 'occupant' ? [] : UnitOwnership.findAll({ where, include: [unitInc] }),
    req.query.role === 'owner' ? [] : UnitOccupancy.findAll({ where, include: [unitInc] }),
  ]);
  const s = (req.query.search || '').trim().toLowerCase();
  const rows = merge(owns, occs).filter((u) => !s || String(u.code).toLowerCase().includes(s));
  return ok(rows, { page: 1, limit: rows.length, total: rows.length, pages: rows.length ? 1 : 0 });
}));

module.exports = r;
module.exports.merge = merge;
