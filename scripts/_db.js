'use strict';
require('dotenv').config();
/** Utilidades compartidas por los scripts: leen las URLs del .env y arman la configuración de pg (con SSL si DB_SSL=true). */
function parse(url) {
  const u = new URL(url);
  return { host: u.searchParams.get('host') || u.hostname, port: u.port ? Number(u.port) : 5432, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1) || 'postgres' };
}
const ssl = () => (process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined);
const clientConfig = (url) => ({ ...parse(url), ssl: ssl() });
/** Conexión administrativa: la del rol dueño del esquema (en Supabase, "postgres"). */
const adminUrl = () => {
  const u = process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
  if (!u) { console.error('✗ Falta DATABASE_ADMIN_URL en el archivo .env'); process.exit(1); }
  return u;
};
module.exports = { parse, clientConfig, adminUrl };
