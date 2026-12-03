'use strict';
/**
 * Acceso a datos de la consola de la plataforma. Trabaja sobre TODAS las empresas y conjuntos, así que usa la conexión
 * administrativa (BYPASSRLS) con SQL explícito; nunca los modelos, que van por la conexión de la API con RLS.
 * Las escrituras van en una transacción que fija app.current_user_id (triggers de auditoría: created_by/updated_by).
 */
const { QueryTypes } = require('sequelize');
const { adminSequelize } = require('../../config/database');

const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const snake = (s) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const camelize = (row) => (row ? Object.fromEntries(Object.entries(row).map(([k, v]) => [camel(k), v])) : row);

/** SELECT → filas en camelCase. `t` = transacción (null fuera de ella). */
const select = async (sql, replacements = {}, t = null) =>
  (await adminSequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction: t })).map(camelize);
const one = async (sql, replacements, t) => (await select(sql, replacements, t))[0] || null;
const exec = async (sql, replacements = {}, t = null) => {
  const [rows] = await adminSequelize.query(sql, { replacements, transaction: t });
  return Array.isArray(rows) ? rows.map(camelize) : rows;
};

/** Transacción administrativa a nombre del superadministrador. */
const tx = (userId, fn) => adminSequelize.transaction(async (t) => {
  await adminSequelize.query(`SELECT set_config('app.current_user_id', :u, true)`, { replacements: { u: userId }, transaction: t });
  return fn(t);
});

/** INSERT de un objeto camelCase (las claves undefined se omiten). Devuelve el id. */
async function insert(table, obj, t) {
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined);
  const [row] = await exec(`INSERT INTO ${table} (${keys.map(snake).join(', ')}) VALUES (${keys.map((k) => `:${k}`).join(', ')}) RETURNING id`, obj, t);
  return row.id;
}

/** UPDATE parcial por id (solo las claves presentes). */
async function update(table, id, obj, t) {
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined);
  if (!keys.length) return;
  await exec(`UPDATE ${table} SET ${keys.map((k) => `${snake(k)} = :${k}`).join(', ')}, updated_at = now() WHERE id = :__id AND deleted_at IS NULL`,
    { ...obj, __id: id }, t);
}

/** Paginación y orden como los del resto de la API: ?page, ?limit, ?sort=campo:asc|desc (solo campos permitidos). */
function paging(q, sortable, defaultSort) {
  const limit = Math.min(Number(q.limit) || 25, 100);
  const page = Math.max(Number(q.page) || 1, 1);
  const [field, dir = 'asc'] = String(q.sort || '').split(',')[0].split(':');
  const order = sortable[field] ? `${sortable[field]} ${dir.toLowerCase() === 'desc' ? 'DESC' : 'ASC'} NULLS LAST` : defaultSort;
  return { limit, page, offset: (page - 1) * limit, order };
}
const meta = (p, total) => ({ page: p.page, limit: p.limit, total, pages: Math.ceil(total / p.limit) });
/** Listado: la consulta trae `count(*) OVER() AS total`; se quita de cada fila. */
const pageResult = (rows, p) => ({ rows: rows.map(({ total, ...r }) => r), meta: meta(p, rows[0]?.total ?? 0) });
const like = (s) => `%${String(s).replace(/[%_\\]/g, '\\$&')}%`;

/** Lo que cambia en la consola afecta a los conjuntos: se vacían las cachés de estado, plan y funcionalidades. */
function clearTenantCaches() {
  require('../../middlewares/tenant').clearComplexCache();
  require('../../middlewares/requireFeature').clearFeatureCache();
  require('../auth/context.routes').clearContextCache();
}

module.exports = { select, one, exec, tx, insert, update, paging, pageResult, like, camelize, clearTenantCaches };
