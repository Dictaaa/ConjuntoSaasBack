'use strict';
/**
 * Crea el rol de la API (el de DATABASE_URL) SIN BYPASSRLS, le da solo los permisos que necesita y,
 * si la base es de Supabase, CIERRA el acceso público de su API REST a las tablas (anon / authenticated).
 * Es seguro ejecutarlo varias veces.
 */
const { Client } = require('pg');
const { parse, clientConfig, adminUrl } = require('./_db');
const { explainDbError } = require('../src/config/dbHints');

(async () => {
  if (!process.env.DATABASE_URL) { console.error('✗ Falta DATABASE_URL en el archivo .env'); process.exit(1); }
  const app = parse(process.env.DATABASE_URL), adm = parse(adminUrl());
  const isPooler = /pooler\.supabase\.com$/.test(app.host);
  const role = isPooler ? app.user.split('.')[0] : app.user;                       // en el pooler el usuario viene como rol.REFERENCIA
  if (!/^[a-z_][a-z0-9_]*$/.test(role)) { console.error(`✗ Nombre de rol no permitido: "${role}" (usa minúsculas, números y _)`); process.exit(1); }
  if (['postgres', 'service_role', 'supabase_admin'].includes(role)) { console.error('✗ DATABASE_URL debe usar un rol propio de la API (por ejemplo saas_app), NO postgres: ese rol se salta el aislamiento entre conjuntos.'); process.exit(1); }
  if (!app.password) { console.error('✗ DATABASE_URL necesita una contraseña para el rol de la API'); process.exit(1); }
  if (isPooler && !app.user.includes('.')) { console.error(`✗ En el pooler de Supabase el usuario debe ser ${role}.REFERENCIA_DEL_PROYECTO`); process.exit(1); }

  const c = new Client(clientConfig(adminUrl()));
  await c.connect();
  const id = c.escapeIdentifier(role), pw = c.escapeLiteral(app.password);
  const exists = (await c.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role])).rowCount > 0;
  await c.query(exists ? `ALTER ROLE ${id} WITH LOGIN PASSWORD ${pw} NOSUPERUSER NOBYPASSRLS` : `CREATE ROLE ${id} LOGIN PASSWORD ${pw} NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`);
  console.log(`✓ Rol ${role} ${exists ? 'actualizado' : 'creado'} (sin BYPASSRLS: el aislamiento por conjunto aplica)`);

  const sql = [
    `GRANT USAGE ON SCHEMA public, app TO ${id}`,
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${id}`,
    `GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO ${id}`,
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${id}`,
    `REVOKE UPDATE, DELETE ON audit_logs FROM ${id}`,                               // la bitácora de auditoría es inmutable para la API
    `ALTER ROLE ${id} SET search_path = public, extensions`,                         // las extensiones (citext, pg_trgm...) pueden vivir en el esquema "extensions"
  ];
  for (const q of sql) await c.query(q);
  // En Supabase las extensiones (citext del correo, pg_trgm...) viven en el esquema "extensions": sin USAGE, cualquier
  // consulta que compare un correo (ej. invitar un usuario) falla con "permission denied for schema extensions".
  const extSchemas = (await c.query(`SELECT DISTINCT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE n.nspname NOT IN ('public', 'pg_catalog')`)).rows;
  for (const { nspname } of extSchemas) await c.query(`GRANT USAGE ON SCHEMA ${c.escapeIdentifier(nspname)} TO ${id}`);
  console.log('✓ Permisos otorgados');

  // Supabase expone el esquema public por una API REST pública con los roles anon/authenticated: se les quita todo.
  const sb = (await c.query(`SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')`)).rows.map((r) => c.escapeIdentifier(r.rolname));
  if (sb.length) {
    const who = sb.join(', ');
    for (const q of [`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${who}`, `REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${who}`, `REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM ${who}`,
      `REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM ${who}`, `REVOKE ALL ON SCHEMA app FROM ${who}`,
      `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM ${who}`, `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM ${who}`, `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM ${who}`]) await c.query(q);
    try { await c.query(`ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM ${who}`); } catch { /* no aplica si el rol actual no es postgres */ }
    console.log('✓ Supabase: se cerró el acceso de anon/authenticated a tus tablas (sin esto, la API pública de Supabase podría leer usuarios y contraseñas cifradas)');
  }
  await c.end();

  // Comprueba la conexión REAL de la API con ese rol (detecta pronto errores de usuario/clave/SSL)
  const t = new Client(clientConfig(process.env.DATABASE_URL));
  await t.connect();
  const r = (await t.query(`SELECT current_user AS u, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass, (SELECT count(*)::int FROM permissions) AS perms`)).rows[0];
  await t.end();
  if (r.bypass) { console.error('✗ El rol de la API tiene BYPASSRLS: no se aplicaría el aislamiento. Usa otro rol.'); process.exit(1); }
  console.log(`✓ Conexión de la API verificada (usuario ${r.u}, ${r.perms} permisos cargados)\n  Siguiente paso:  npm run models:generate   y luego   npm run seed:demo`);
})().catch((e) => { console.error('✗', e.message); const h = explainDbError(e); if (h) console.error('  →', h); process.exit(1); });
