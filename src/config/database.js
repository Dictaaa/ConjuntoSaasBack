'use strict';
/**
 * Dos conexiones:
 *  - sequelize      -> rol de la API (sin BYPASSRLS). Todo lo "de negocio" pasa por aquí dentro
 *                      de una transacción que fija app.current_complex_id (ver core/transaction.js).
 *  - adminSequelize -> rol administrativo (BYPASSRLS). SOLO auth, resolución de permisos y jobs.
 *                      Si no se define DATABASE_ADMIN_URL se reutiliza DATABASE_URL (solo desarrollo).
 *
 * CLS: con useCLS toda consulta hecha dentro de sequelize.transaction(cb) usa esa transacción
 * automáticamente. OJO: useCLS es global; por eso las consultas administrativas pasan
 * `transaction: null` explícito (ver adminQuery) para no "heredar" la transacción del tenant.
 */
const cls = require('cls-hooked');
const { Sequelize, QueryTypes } = require('sequelize');
const env = require('./env');
const logger = require('./logger');

Sequelize.useCLS(cls.createNamespace('saas-tx'));

function build(url, poolMax) {
  const u = new URL(url);
  return new Sequelize(u.pathname.slice(1), decodeURIComponent(u.username), decodeURIComponent(u.password), {
    host: u.searchParams.get('host') || u.hostname, // admite sockets unix: ?host=/var/run/postgresql
    port: u.port ? Number(u.port) : 5432,
    dialect: 'postgres',
    logging: env.NODE_ENV === 'development' && env.LOG_LEVEL === 'debug' ? (m) => logger.debug(m) : false,
    pool: { max: poolMax, min: 0, idle: 10000, acquire: 30000 },
    define: { underscored: true, freezeTableName: true },
    timezone: '+00:00',
    dialectOptions: env.DB_SSL === 'true' ? { ssl: { require: true, rejectUnauthorized: false } } : {},
  });
}

const sequelize = build(env.DATABASE_URL, env.DB_POOL_MAX);
const adminSequelize = env.DATABASE_ADMIN_URL ? build(env.DATABASE_ADMIN_URL, 5) : sequelize;

/** SELECT administrativo (ignora RLS). Devuelve filas. */
const adminQuery = (sql, replacements = {}) =>
  adminSequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction: null });

/** INSERT/UPDATE/DELETE administrativo. Con RETURNING devuelve filas. */
const adminExec = async (sql, replacements = {}) => {
  const [rows] = await adminSequelize.query(sql, { replacements, transaction: null });
  return rows;
};

module.exports = { sequelize, adminSequelize, adminQuery, adminExec, Sequelize };
