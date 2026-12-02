'use strict';
/**
 * Crea el esquema ejecutando database/sql/*.sql con la conexión administrativa.
 * Todo corre dentro de UNA transacción: si algo falla, no queda nada a medias y puedes reintentar.
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { clientConfig, adminUrl } = require('./_db');
const { explainDbError } = require('../src/config/dbHints');

(async () => {
  const client = new Client(clientConfig(adminUrl()));
  await client.connect();
  const { rows } = await client.query(`SELECT to_regclass('public.users') AS u`);
  if (rows[0].u) { console.log('ℹ La base ya tiene el esquema (existe la tabla users). No se hace nada.\n  Si quieres reconstruirla desde cero, vacía el esquema public primero (ver README).'); await client.end(); return; }
  const dir = path.join(__dirname, '..', 'database', 'sql');
  const files = process.env.DB_INIT_SQL ? [process.env.DB_INIT_SQL] : fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => path.join(dir, f));
  try {
    await client.query('BEGIN');
    for (const f of files) { console.log('→ Ejecutando', path.basename(f), '(puede tardar un minuto)...'); await client.query(fs.readFileSync(f, 'utf8')); }
    await client.query('COMMIT');
    console.log('✓ Esquema creado. Siguiente paso:  npm run db:roles');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
  await client.end();
})().catch((e) => { console.error('✗', e.message); const h = explainDbError(e); if (h) console.error('  →', h); process.exit(1); });
