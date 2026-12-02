'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
process.env.NODE_ENV = 'test';
const app = require('../src/app');
const { adminExec, adminQuery, sequelize, adminSequelize } = require('../src/config/database');
const { client, mkUser, PASS } = require('./helpers');

const sfx = crypto.randomBytes(3).toString('hex');
let server, api, login; const S = {};
const cents = (s) => Math.round(Number(s) * 100);
const daily = (ea) => (1 + ea / 100) ** (1 / 365) - 1;
const money = (c) => (c / 100).toFixed(2);

// usury_rates es una tabla GLOBAL: se limpian las tasas de corridas anteriores de este test
const cleanRates = async () => {
  await adminExec(`DELETE FROM interest_calculations WHERE usury_rate_id IN (SELECT id FROM usury_rates WHERE resolution LIKE 'Res 2026-%')`);
  await adminExec(`DELETE FROM usury_rates WHERE resolution LIKE 'Res 2026-%'`);
};

before(async () => {
  await cleanRates();
  server = app.listen(0); ({ api, login } = client(`http://127.0.0.1:${server.address().port}`));
  const [plan] = await adminQuery(`SELECT id FROM plans WHERE code = 'professional'`);
  const [co] = await adminExec(`INSERT INTO management_companies (slug, legal_name, tax_id) VALUES (:s, 'Empresa I', :t) RETURNING id`, { s: `i-${sfx}`, t: `7001${sfx}` });
  await adminExec(`INSERT INTO subscriptions (company_id, plan_id, status) VALUES (:c, :p, 'active')`, { c: co.id, p: plan.id });
  const [cx] = await adminExec(`INSERT INTO complexes (company_id, slug, name, status) VALUES (:c, :s, 'Conjunto I', 'active') RETURNING id`, { c: co.id, s: `ci-${sfx}` });
  S.cx = cx.id; S.co = co.id;
  S.admin = `int.admin.${sfx}@test.co`; await mkUser(S.admin, 'complex_admin', cx.id);
  S.root = `int.root.${sfx}@test.co`;
  await adminExec(`INSERT INTO users (email, password_hash, first_name, status, is_platform_admin) VALUES (:e, :h, 'Root', 'active', true)`, { e: S.root, h: await bcrypt.hash(PASS, 4) });
  S.tok = await login(S.admin); S.rootTok = await login(S.root);
  S.o = { token: S.tok, complex: cx.id }; S.r = { token: S.rootTok, complex: cx.id };
});
after(async () => { await cleanRates(); server.close(); await sequelize.close(); await adminSequelize.close(); });

test('conceptos y tarifas: validaciones, vigencias sin cruce y vista previa', async () => {
  const concepts = await api('GET', '/fee-concepts', S.o);
  const adm = concepts.body.data.find((c) => c.code === 'ADM'); S.adm = adm.id;
  assert.equal(adm.calculationMethod, 'by_coefficient');
  assert.equal((await api('POST', '/fee-concepts', { ...S.o, body: { code: 'adm', name: 'Dup', conceptType: 'other' } })).status, 409); // code se normaliza a mayúsculas
  const nc = await api('POST', '/fee-concepts', { ...S.o, body: { code: 'cuota2', name: 'Cuota piscina', conceptType: 'other', calculationMethod: 'fixed', accruesInterest: false } });
  assert.equal(nc.status, 201); assert.equal(nc.body.data.code, 'CUOTA2');

  const mk = (b) => api('POST', '/fee-schedules', { ...S.o, body: { feeConceptId: adm.id, name: 'Cuota', ...b } });
  assert.equal((await mk({ validFrom: '2026-01-01', totalAmount: 0 })).status, 422);                       // by_coefficient exige totalAmount > 0
  const s1 = await mk({ name: 'Cuota S1 2026', validFrom: '2026-01-01', validTo: '2026-06-30', totalAmount: 10000000 });
  assert.equal(s1.status, 201);
  assert.equal((await mk({ validFrom: '2026-06-01', totalAmount: 11000000 })).body.error.code, 'SCHEDULE_OVERLAP');
  const s2 = await mk({ name: 'Cuota S2 2026', validFrom: '2026-07-01', totalAmount: 12000000 });
  assert.equal(s2.status, 201); S.s2 = s2.body.data.id;
  assert.equal((await api('PATCH', `/fee-schedules/${S.s2}`, { ...S.o, body: { validFrom: '2026-06-15' } })).status, 409);

  S.u1 = (await api('POST', '/units', { ...S.o, body: { code: 'I-101', coefficient: 40 } })).body.data.id;
  S.u2 = (await api('POST', '/units', { ...S.o, body: { code: 'I-102', coefficient: 30 } })).body.data.id;
  const pv = await api('GET', `/fee-schedules/${S.s2}/preview`, S.o);
  assert.equal(pv.body.data.totals.monthlyBilled, '8400000.00');
  assert.equal(pv.body.data.items.find((i) => i.code === 'I-101').amount, '4800000.00');
  assert.equal(pv.body.data.totals.coefficientSum, 70);
  assert.ok(pv.body.data.warnings.some((w) => /suman 70/.test(w)));
});

test('configuración de facturación: mora sin anatocismo y tasa obligatoria', async () => {
  const g = await api('GET', '/billing-settings', S.o);
  assert.equal(g.body.data.interestRateType, 'usury_max'); assert.equal(g.body.data.interestEnabled, true);
  assert.equal((await api('PATCH', '/billing-settings', { ...S.o, body: { interestCompounded: true } })).status, 400);
  assert.equal((await api('PATCH', '/billing-settings', { ...S.o, body: { interestRateType: 'fixed_annual' } })).status, 422);
  assert.equal((await api('PATCH', '/billing-settings', { ...S.o, body: { graceDays: 0, dueDay: 10 } })).status, 200);
});

test('tasa de usura: solo superadmin escribe; sin cruces', async () => {
  const mk = (from, to, ea) => api('POST', '/usury-rates', { ...S.r, body: { validFrom: from, validTo: to, annualEffectiveRate: ea, resolution: `Res ${from}` } });
  assert.equal((await api('POST', '/usury-rates', { ...S.o, body: { validFrom: '2026-10-01', validTo: '2026-10-31', annualEffectiveRate: 22 } })).status, 403);
  assert.equal((await mk('2026-10-01', '2026-10-31', 22)).status, 201);
  assert.equal((await mk('2026-10-15', '2026-11-15', 23)).status, 409);
  S.mkRate = mk;
  const l = await api('GET', '/usury-rates', S.o); // cualquier staff lo lee
  assert.equal(l.status, 200); assert.ok(l.body.data.length >= 1);
});

test('mora: simulación, falta de tasa, cobro, idempotencia, pagos e intereses primero', async () => {
  // factura de capital: $1.000.000, vence 2026-11-10
  const inv = await api('POST', '/invoices', { ...S.o, body: { unitId: S.u1, issueDate: '2026-11-01', dueDate: '2026-11-10', items: [{ description: 'Admin nov', unitPrice: 1000000 }] } });
  await api('POST', `/invoices/${inv.body.data.id}/issue`, S.o); S.cap = inv.body.data.id;
  const calc = (body) => api('POST', '/interest/calculate', { ...S.o, body });

  // 1) no hay tasa de usura para noviembre -> advertencia, no se cobra
  const noRate = await calc({ asOf: '2026-11-30' });
  assert.equal(noRate.body.data.items.length, 0); assert.match(noRate.body.data.warnings[0], /no hay tasa de usura/);
  await S.mkRate('2026-11-01', '2026-11-30', 24); await S.mkRate('2026-12-01', '2026-12-31', 26);

  // 2) simulación (dryRun por defecto): 20 días (11-11 → 11-30) a 24% E.A.
  const exp1 = Math.round(1e8 * daily(24) * 20);
  const sim = await calc({ asOf: '2026-11-30' });
  assert.equal(sim.body.data.dryRun, true); assert.equal(sim.body.data.items.length, 1);
  const it = sim.body.data.items[0];
  assert.equal(cents(it.interest), exp1);
  assert.deepEqual([it.segments[0].from, it.segments[0].to, it.segments[0].days, it.segments[0].annualRate], ['2026-11-11', '2026-11-30', 20, 24]);
  assert.equal((await adminQuery(`SELECT 1 FROM invoices WHERE complex_id = :c AND invoice_type = 'interest'`, { c: S.cx })).length, 0);

  // 3) cobro real: crea factura de intereses emitida
  const real = await calc({ asOf: '2026-11-30', dryRun: false });
  assert.equal(real.body.data.invoicesCreated.length, 1);
  assert.equal(cents(real.body.data.invoicesCreated[0].total), exp1);
  S.intInv = real.body.data.invoicesCreated[0].id;
  const [row] = await adminQuery(`SELECT invoice_type, status, balance FROM invoices WHERE id = :i`, { i: S.intInv });
  assert.deepEqual([row.invoice_type, row.status], ['interest', 'issued']);

  // 4) idempotente
  const again = await calc({ asOf: '2026-11-30', dryRun: false });
  assert.equal(again.body.data.items.length, 0); assert.equal(again.body.data.invoicesCreated.length, 0);

  // 5) pago de $400.000 el 2026-12-05: primero cubre los intereses, el resto abona al capital
  const pay = await api('POST', '/payments', { ...S.o, body: { unitId: S.u1, amount: 400000, paymentDate: '2026-12-05', autoConfirm: true } });
  assert.equal(pay.status, 201);
  const [ii] = await adminQuery(`SELECT status, amount_paid FROM invoices WHERE id = :i`, { i: S.intInv });
  const [cc] = await adminQuery(`SELECT status, amount_paid FROM invoices WHERE id = :i`, { i: S.cap });
  assert.equal(ii.status, 'paid'); assert.equal(cents(ii.amount_paid), exp1);
  const capPaid = 40000000 - exp1; assert.equal(cents(cc.amount_paid), capPaid);

  // 6) 12-01 → 12-10 a 26%: tramo 1 (5 días, saldo completo) y tramo 2 (5 días, saldo tras el pago, que rige desde 12-06)
  const b1 = 1e8, b2 = 1e8 - capPaid;
  const exp2 = Math.round(b1 * daily(26) * 5) + Math.round(b2 * daily(26) * 5);
  const r2 = await calc({ asOf: '2026-12-10', dryRun: false });
  assert.equal(r2.body.data.items.length, 1);   // la factura de intereses NO genera mora (sin anatocismo)
  assert.equal(r2.body.data.items[0].segments.length, 2);
  assert.deepEqual(r2.body.data.items[0].segments.map((s) => [s.from, s.to, s.days]), [['2026-12-01', '2026-12-05', 5], ['2026-12-06', '2026-12-10', 5]]);
  assert.equal(cents(r2.body.data.items[0].interest), exp2);

  // 7) siguiente corrida solo toma los días nuevos (12-11 → 12-20)
  const r3 = await calc({ asOf: '2026-12-20', dryRun: false });
  assert.equal(cents(r3.body.data.items[0].interest), Math.round(b2 * daily(26) * 10));
  const [n] = await adminQuery(`SELECT count(*)::int AS n FROM interest_calculations WHERE invoice_id = :i`, { i: S.cap });
  assert.equal(n.n, 4); // 1 + 2 + 1 tramos registrados
});

test('días de gracia y topes: tasa fija limitada por la usura', async () => {
  const inv = await api('POST', '/invoices', { ...S.o, body: { unitId: S.u2, issueDate: '2026-12-01', dueDate: '2026-12-15', items: [{ description: 'Admin dic', unitPrice: 500000 }] } });
  await api('POST', `/invoices/${inv.body.data.id}/issue`, S.o); S.cap2 = inv.body.data.id;
  const calc = (b) => api('POST', '/interest/calculate', { ...S.o, body: { unitId: S.u2, ...b } });

  await api('PATCH', '/billing-settings', { ...S.o, body: { graceDays: 5 } });
  assert.equal((await calc({ asOf: '2026-12-20' })).body.data.evaluated, 0);           // 15 + 5 días de gracia: aún no está en mora
  await api('PATCH', '/billing-settings', { ...S.o, body: { graceDays: 0 } });
  const g0 = await calc({ asOf: '2026-12-20' });
  assert.equal(g0.body.data.items[0].segments[0].from, '2026-12-16');                  // mora desde el día siguiente al vencimiento
  assert.equal(g0.body.data.items[0].segments[0].days, 5);

  await api('PATCH', '/billing-settings', { ...S.o, body: { interestRateType: 'fixed_annual', interestRate: 40 } });
  assert.equal((await calc({ asOf: '2026-12-31' })).body.data.items[0].segments[0].annualRate, 26);   // 40% se limita a la usura (26%)
  await api('PATCH', '/billing-settings', { ...S.o, body: { interestRateType: 'fixed_monthly', interestRate: 1.5 } });
  const m = (await calc({ asOf: '2026-12-31' })).body.data.items[0].segments[0].annualRate;
  assert.ok(Math.abs(m - ((1.015 ** 12 - 1) * 100)) < 1e-9);                           // 1,5% mensual ≈ 19,56% E.A. (< usura)
  await api('PATCH', '/billing-settings', { ...S.o, body: { interestRateType: 'usury_max', interestRate: null } });
});

test('job diario: liquida todos los conjuntos activos', async () => {
  const job = require('../src/jobs/calculateLateInterest.job');
  const r = await job.runForComplex({ id: S.cx, company_id: S.co, timezone: 'America/Bogota' }, { asOf: '2026-12-31' });
  assert.equal(r.invoicesCreated.length, 2);                                           // vivienda 1 (12-21 → 12-31) y vivienda 2 (12-16 → 12-31)
  const u2 = r.items.find((i) => i.invoiceId === S.cap2);
  assert.equal(u2.segments[0].days, 16);
  assert.equal(cents(u2.interest), Math.round(50000000 * daily(26) * 16));
  const again = await job.runForComplex({ id: S.cx, company_id: S.co, timezone: 'America/Bogota' }, { asOf: '2026-12-31' });
  assert.equal(again.invoicesCreated.length, 0);
  assert.equal(typeof job.run, 'function');
});
