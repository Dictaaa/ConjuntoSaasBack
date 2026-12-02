'use strict';
/**
 * Crea un conjunto de demostración para probar la API: empresa, suscripción activa, conjunto, torre, 10 viviendas
 * (coeficientes que suman 100 %), tarifa de administración, un puesto de portería y 3 usuarios.
 * Es seguro ejecutarlo varias veces (no duplica). NO lo uses como datos reales.
 */
const bcrypt = require('bcryptjs');
const { adminQuery, adminExec, adminSequelize, sequelize } = require('../src/config/database');
const { explainDbError } = require('../src/config/dbHints');

const PASSWORD = process.env.DEMO_PASSWORD || 'Demo12345678';
const USERS = [
  { email: 'admin@demo.co', first: 'Administrador', last: 'Demo', role: 'complex_admin' },
  { email: 'guarda@demo.co', first: 'Guarda', last: 'Demo', role: 'security_guard' },
  { email: 'propietario@demo.co', first: 'Propietario', last: 'Demo', role: 'owner', owner: true },
];

(async () => {
  const one = async (sql, r) => (await adminQuery(sql, r))[0];
  const plan = await one(`SELECT id FROM plans WHERE code = 'professional'`);
  if (!plan) throw new Error('relation "plans" is empty: ejecuta npm run db:init');

  let company = await one(`SELECT id FROM management_companies WHERE slug = 'demo-admin' AND deleted_at IS NULL`);
  if (!company) company = (await adminExec(`INSERT INTO management_companies (slug, legal_name, trade_name, tax_id, status) VALUES ('demo-admin', 'Administradora Demo S.A.S.', 'Administradora Demo', '900000001', 'active') RETURNING id`))[0];
  if (!(await one(`SELECT 1 AS x FROM subscriptions WHERE company_id = :c AND status IN ('trialing','active','past_due') AND deleted_at IS NULL`, { c: company.id })))
    await adminExec(`INSERT INTO subscriptions (company_id, plan_id, status, price) VALUES (:c, :p, 'active', 0)`, { c: company.id, p: plan.id });

  let cx = await one(`SELECT id FROM complexes WHERE slug = 'conjunto-demo' AND deleted_at IS NULL`);
  if (!cx) cx = (await adminExec(`INSERT INTO complexes (company_id, slug, name, status, address) VALUES (:c, 'conjunto-demo', 'Conjunto Residencial Demo', 'active', 'Calle 1 # 2-3') RETURNING id`, { c: company.id }))[0];   // un trigger carga conceptos, categorías, turnos y consecutivos
  const C = { c: cx.id };

  await adminExec(`INSERT INTO buildings (complex_id, code, name, building_type) VALUES (:c, 'T1', 'Torre 1', 'tower') ON CONFLICT DO NOTHING`, C);
  const tower = await one(`SELECT id FROM buildings WHERE complex_id = :c AND code = 'T1' AND deleted_at IS NULL`, C);
  for (let i = 1; i <= 10; i++) {
    await adminExec(`INSERT INTO units (complex_id, building_id, code, number, kind, occupancy_status, coefficient, private_area_m2, bedrooms, bathrooms)
                     VALUES (:c, :b, :code, :n, 'apartment', 'owner_occupied', 10, 65, 3, 2) ON CONFLICT DO NOTHING`, { ...C, b: tower.id, code: `D-1${String(i).padStart(2, '0')}`, n: String(100 + i) });
  }
  await adminExec(`INSERT INTO access_points (complex_id, code, name, access_point_type) VALUES (:c, 'PORT1', 'Portería principal', 'main_gate') ON CONFLICT DO NOTHING`, C);

  const adm = await one(`SELECT id FROM fee_concepts WHERE complex_id = :c AND code = 'ADM' AND deleted_at IS NULL`, C);
  if (adm && !(await one(`SELECT 1 AS x FROM fee_schedules WHERE complex_id = :c AND fee_concept_id = :f AND deleted_at IS NULL`, { ...C, f: adm.id })))
    await adminExec(`INSERT INTO fee_schedules (complex_id, fee_concept_id, name, valid_from, total_amount) VALUES (:c, :f, 'Cuota de administración demo', date_trunc('year', now())::date, 10000000)`, { ...C, f: adm.id });

  const hash = await bcrypt.hash(PASSWORD, Number(process.env.BCRYPT_ROUNDS || 12));
  for (const u of USERS) {
    let user = await one(`SELECT id FROM users WHERE lower(email::text) = :e AND deleted_at IS NULL`, { e: u.email });
    if (!user) user = (await adminExec(`INSERT INTO users (email, password_hash, first_name, last_name, status, email_verified_at) VALUES (:e, :h, :f, :l, 'active', now()) RETURNING id`, { e: u.email, h: hash, f: u.first, l: u.last }))[0];
    let personId = null;
    if (u.owner) {
      let p = await one(`SELECT id FROM persons WHERE complex_id = :c AND document_number = '1000000001' AND deleted_at IS NULL`, C);
      if (!p) p = (await adminExec(`INSERT INTO persons (complex_id, user_id, document_number, first_name, last_name, email, mobile) VALUES (:c, :u, '1000000001', :f, :l, :e, '3001234567') RETURNING id`, { ...C, u: user.id, f: u.first, l: u.last, e: u.email }))[0];
      personId = p.id;
      const unit = await one(`SELECT id FROM units WHERE complex_id = :c AND code = 'D-101' AND deleted_at IS NULL`, C);
      await adminExec(`INSERT INTO unit_ownerships (complex_id, unit_id, person_id, is_primary) SELECT :c, :u, :p, true WHERE NOT EXISTS (SELECT 1 FROM unit_ownerships WHERE unit_id = :u AND person_id = :p AND end_date IS NULL AND deleted_at IS NULL)`, { ...C, u: unit.id, p: personId });
      await adminExec(`INSERT INTO unit_occupancies (complex_id, unit_id, person_id, resident_type, is_primary_contact) SELECT :c, :u, :p, 'owner', true WHERE NOT EXISTS (SELECT 1 FROM unit_occupancies WHERE unit_id = :u AND person_id = :p AND end_date IS NULL AND deleted_at IS NULL)`, { ...C, u: unit.id, p: personId });
    }
    const role = await one(`SELECT id FROM roles WHERE code = :r AND is_system`, { r: u.role });
    await adminExec(`INSERT INTO memberships (user_id, role_id, complex_id, person_id, is_default) SELECT :u, :r, :c, :p, true WHERE NOT EXISTS (SELECT 1 FROM memberships WHERE user_id = :u AND role_id = :r AND complex_id = :c AND deleted_at IS NULL)`, { ...C, u: user.id, r: role.id, p: personId });
  }
  console.log(`\n✓ Conjunto demo listo (id ${cx.id})\n\n  Usuario                  Rol              Contraseña\n${USERS.map((u) => `  ${u.email.padEnd(24)} ${u.role.padEnd(16)} ${PASSWORD}`).join('\n')}\n\n  Siguiente:  npm run dev   (y en otra terminal)   npm run smoke\n  ⚠ Son datos de PRUEBA: no los dejes en una base de producción.\n`);
  await adminSequelize.close(); if (sequelize !== adminSequelize) await sequelize.close();
})().catch((e) => { console.error('✗', e.message); const h = explainDbError(e); if (h) console.error('  →', h); process.exit(1); });
