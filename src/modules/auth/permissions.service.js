'use strict';
/** Resuelve los permisos efectivos = permisos del rol + excepciones concedidas - excepciones revocadas. */
const { adminQuery } = require('../../config/database');
const TtlCache = require('../../core/cache');

const cache = new TtlCache(60_000);

async function permissionsForMemberships(membershipIds) {
  if (!membershipIds.length) return new Set();
  const key = [...membershipIds].sort().join(',');
  return cache.wrap(key, async () => {
    const fromRoles = await adminQuery(
      `SELECT DISTINCT p.code FROM memberships m
         JOIN role_permissions rp ON rp.role_id = m.role_id
         JOIN permissions p ON p.id = rp.permission_id
        WHERE m.id IN (:ids)`, { ids: membershipIds });
    const overrides = await adminQuery(
      `SELECT p.code, mp.is_granted FROM membership_permissions mp
         JOIN permissions p ON p.id = mp.permission_id WHERE mp.membership_id IN (:ids) AND mp.deleted_at IS NULL`, { ids: membershipIds });
    const set = new Set(fromRoles.map((r) => r.code));
    for (const o of overrides) o.is_granted ? set.add(o.code) : set.delete(o.code);
    return set;
  });
}
const clearPermissionCache = () => cache.clear(); // llamar al editar roles/permisos/membresías
module.exports = { permissionsForMemberships, clearPermissionCache };
