'use strict';
/**
 * Genera src/models/generated/*.model.js (un modelo por tabla) y associations.generated.js
 * leyendo el catálogo de PostgreSQL. Ejecutar tras cada cambio de esquema:  npm run models:generate
 *
 * NO editar los archivos generados. La lógica de negocio va en services; las asociaciones/campos
 * extra, en src/models/index.js.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { clientConfig, adminUrl } = require('./_db');
const { explainDbError } = require('../src/config/dbHints');

const OUT = path.join(__dirname, '..', 'src', 'models', 'generated');
const SKIP_FK_COLS = new Set(['created_by', 'updated_by']);

const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const pascal = (s) => camel(s).replace(/^./, (c) => c.toUpperCase());
const singular = (s) => s.replace(/ies$/, 'y').replace(/sses$/, 'ss').replace(/(x|ch|sh)es$/, '$1').replace(/(?<!s)s$/, '');
function modelNameOf(table) {
  const parts = table.split('_');
  parts[parts.length - 1] = singular(parts[parts.length - 1]);
  return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
}

function mapType(col) {
  const t = col.type.replace(/^[a-z_]+\./, '');                // 'extensions.citext' -> 'citext' (Supabase instala las extensiones en otro esquema)
  if (col.is_enum) return `DataTypes.ENUM(${col.enum_values.map((v) => `'${v}'`).join(', ')})`;
  let m;
  if (t.endsWith('[]')) {
    const inner = mapType({ ...col, type: t.slice(0, -2) });
    return `DataTypes.ARRAY(${inner})`;
  }
  if ((m = t.match(/^character varying\((\d+)\)$/))) return `DataTypes.STRING(${m[1]})`;
  if ((m = t.match(/^character\((\d+)\)$/))) return `DataTypes.CHAR(${m[1]})`;
  if ((m = t.match(/^numeric\((\d+),(\d+)\)$/))) return `DataTypes.DECIMAL(${m[1]}, ${m[2]})`;
  const simple = {
    uuid: 'DataTypes.UUID', text: 'DataTypes.TEXT', citext: 'DataTypes.CITEXT', integer: 'DataTypes.INTEGER',
    smallint: 'DataTypes.SMALLINT', bigint: 'DataTypes.BIGINT', boolean: 'DataTypes.BOOLEAN', date: 'DataTypes.DATEONLY',
    'timestamp with time zone': 'DataTypes.DATE', 'time without time zone': 'DataTypes.TIME', jsonb: 'DataTypes.JSONB',
    json: 'DataTypes.JSON', inet: 'DataTypes.INET', numeric: 'DataTypes.DECIMAL', 'character varying': 'DataTypes.STRING',
    'double precision': 'DataTypes.DOUBLE', real: 'DataTypes.FLOAT',
  };
  if (simple[t]) return simple[t];
  throw new Error(`Tipo no soportado: ${t}`);
}

(async () => {
  const client = new Client(clientConfig(adminUrl()));
  await client.connect();

  const cols = (await client.query(`
    SELECT c.relname AS tbl, a.attname AS col, a.attnum, format_type(a.atttypid, a.atttypmod) AS type,
           (t.typtype = 'e') AS is_enum,
           (SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid = t.oid) AS enum_values,
           a.attnotnull AS notnull, a.atthasdef AS hasdef, (a.attgenerated <> '') AS generated,
           COALESCE((SELECT true FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary AND a.attnum = ANY (i.indkey)), false) AS is_pk
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_type t ON t.oid = a.atttypid
     WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relispartition AND a.attnum > 0 AND NOT a.attisdropped
     ORDER BY c.relname, a.attnum`)).rows;

  const fks = (await client.query(`
    SELECT cl.relname AS tbl, a.attname AS col, pcl.relname AS ref_tbl
      FROM pg_constraint c JOIN pg_class cl ON cl.oid = c.conrelid JOIN pg_class pcl ON pcl.oid = c.confrelid
      JOIN pg_namespace n ON n.oid = cl.relnamespace JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND n.nspname = 'public' AND array_length(c.conkey, 1) = 1 AND NOT cl.relispartition
     ORDER BY cl.relname, a.attnum`)).rows;
  await client.end();

  const byTable = {};
  for (const c of cols) (byTable[c.tbl] ||= []).push(c);

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const names = {};
  for (const [tbl, columns] of Object.entries(byTable)) {
    const name = modelNameOf(tbl);
    names[tbl] = name;
    const has = (c) => columns.some((x) => x.col === c);
    const timestamps = has('created_at');
    const paranoid = has('deleted_at');
    const pkCols = columns.filter((c) => c.is_pk);

    const skip = (c) => (timestamps && (c.col === 'created_at' || c.col === 'updated_at')) || (paranoid && c.col === 'deleted_at');
    const attrs = columns.filter((c) => !skip(c))
      .map((c) => {
        const o = [`type: ${mapType(c)}`];
        if (c.is_pk) o.push('primaryKey: true');
        // Sequelize inserta NULL explícito en las PK sin defaultValue (ignora el DEFAULT de la BD): se genera en JS
        if (c.is_pk && c.hasdef && c.type === 'uuid') o.push('defaultValue: DataTypes.UUIDV4');
        if (c.is_pk && c.hasdef && c.type === 'timestamp with time zone') o.push('defaultValue: DataTypes.NOW');
        // allowNull = true si la BD pone el valor (default / generada), para que la BD decida
        o.push(`allowNull: ${!(c.notnull && !c.hasdef && !c.generated && !c.is_pk)}`);
        o.push(`field: '${c.col}'`);
        if (c.generated) o.push('set() { /* columna generada por PostgreSQL: solo lectura */ }');
        return `    ${camel(c.col)}: { ${o.join(', ')} },`;
      });

    const opts = [`tableName: '${tbl}'`, 'underscored: true', `timestamps: ${timestamps}`];
    if (timestamps) { opts.push(`createdAt: 'createdAt'`); opts.push(has('updated_at') ? `updatedAt: 'updatedAt'` : 'updatedAt: false'); }
    if (paranoid) { opts.push('paranoid: true'); opts.push(`deletedAt: 'deletedAt'`); }

    const src = `'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: ${tbl}${pkCols.length > 1 ? ', PK compuesta' : ''})
module.exports = (sequelize, DataTypes) => sequelize.define('${name}', {
${attrs.join('\n')}
}, { ${opts.join(', ')} });
`;
    fs.writeFileSync(path.join(OUT, `${tbl}.model.js`), src);
  }

  // ---- asociaciones a partir de FKs ----
  const usable = fks.filter((f) => !SKIP_FK_COLS.has(f.col) && names[f.tbl] && names[f.ref_tbl]);
  const hasManyCount = {};
  for (const f of usable) hasManyCount[`${f.ref_tbl}|${f.tbl}`] = (hasManyCount[`${f.ref_tbl}|${f.tbl}`] || 0) + 1;
  const lines = [];
  const used = {}; // alias usados por modelo
  const claim = (model, alias) => { used[model] ||= new Set(); let a = alias, i = 2; while (used[model].has(a)) a = `${alias}${i++}`; used[model].add(a); return a; };
  const attrNames = (tbl) => new Set(byTable[tbl].map((c) => camel(c.col)));

  for (const f of usable) {
    const child = names[f.tbl], parent = names[f.ref_tbl];
    let belongsAlias = f.col.endsWith('_id') ? camel(f.col.slice(0, -3)) : `${camel(f.col)}${parent}`;
    if (attrNames(f.tbl).has(belongsAlias)) belongsAlias += 'Rel';
    belongsAlias = claim(child, belongsAlias);
    const self = f.tbl === f.ref_tbl;
    let manyAlias = self ? 'children' : camel(f.tbl);
    if (!self && hasManyCount[`${f.ref_tbl}|${f.tbl}`] > 1) manyAlias += `By${pascal(f.col.replace(/_id$/, ''))}`;
    if (attrNames(f.ref_tbl).has(manyAlias)) manyAlias += 'List';
    manyAlias = claim(parent, manyAlias);
    lines.push(`  m.${child}.belongsTo(m.${parent}, { foreignKey: '${camel(f.col)}', as: '${belongsAlias}', constraints: false });`);
    lines.push(`  m.${parent}.hasMany(m.${child}, { foreignKey: '${camel(f.col)}', as: '${manyAlias}', constraints: false });`);
  }
  fs.writeFileSync(path.join(OUT, '_associations.js'), `'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO
module.exports = (m) => {
${lines.join('\n')}
};
`);
  console.log(`Generados ${Object.keys(names).length} modelos y ${usable.length} relaciones en ${OUT}`);
})().catch((e) => { console.error('✗', e.message); const h = explainDbError(e); if (h) console.error('  →', h); process.exit(1); });
