'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
process.env.NODE_ENV = 'test';
const app = require('../src/app');
const { adminExec, adminQuery, sequelize, adminSequelize } = require('../src/config/database');
const { client, mkUser } = require('./helpers');

const sfx = crypto.randomBytes(3).toString('hex');
let server, api, login; const S = {};

before(async () => {
  server = app.listen(0); ({ api, login } = client(`http://127.0.0.1:${server.address().port}`));
  const [plan] = await adminQuery(`SELECT id FROM plans WHERE code = 'professional'`);
  const [co] = await adminExec(`INSERT INTO management_companies (slug, legal_name, tax_id) VALUES (:s, 'Empresa F', :t) RETURNING id`, { s: `f-${sfx}`, t: `8001${sfx}` });
  await adminExec(`INSERT INTO subscriptions (company_id, plan_id, status) VALUES (:c, :p, 'active')`, { c: co.id, p: plan.id });
  const [cx] = await adminExec(`INSERT INTO complexes (company_id, slug, name, status) VALUES (:c, :s, 'Conjunto F', 'active') RETURNING id`, { c: co.id, s: `cf-${sfx}` });
  S.cx = cx.id; S.co = co.id;
  S.admin = `fin.admin.${sfx}@test.co`; S.owner = `fin.owner.${sfx}@test.co`;
  await mkUser(S.admin, 'complex_admin', cx.id);
  S.ownerPerson = (await adminExec(`INSERT INTO persons (complex_id, document_number, first_name) VALUES (:c, :d, 'Dueña') RETURNING id`, { c: cx.id, d: `P${sfx}` }))[0].id;
  await mkUser(S.owner, 'owner', cx.id, null, S.ownerPerson);
  S.tok = await login(S.admin); S.ownerTok = await login(S.owner);
  S.o = { token: S.tok, complex: cx.id };
});
after(async () => { server.close(); await sequelize.close(); await adminSequelize.close(); });

test('persons: validación por tipo, duplicado, búsqueda y detalle', async () => {
  assert.equal((await api('POST', '/persons', { ...S.o, body: { documentNumber: '123' } })).status, 400); // falta firstName
  assert.equal((await api('POST', '/persons', { ...S.o, body: { personKind: 'legal', documentType: 'NIT', documentNumber: '9001' } })).status, 400); // falta legalName
  const c = await api('POST', '/persons', { ...S.o, body: { documentNumber: `C${sfx}`, firstName: 'Luis', lastName: 'Pérez', email: 'luis@test.co' } });
  assert.equal(c.status, 201); assert.equal(c.body.data.fullName, 'Luis Pérez'); // columna generada por la BD
  assert.equal((await api('POST', '/persons', { ...S.o, body: { documentNumber: `C${sfx}`, firstName: 'Otro' } })).status, 409);
  const l = await api('GET', '/persons?search=Pérez', S.o);
  assert.equal(l.body.meta.total, 1);
  const d = await api('GET', `/persons/${c.body.data.id}`, S.o);
  assert.deepEqual(d.body.data.ownerships, []);
});

test('facturación mensual masiva por coeficiente (idempotente)', async () => {
  const mk = async (code, coef) => (await api('POST', '/units', { ...S.o, body: { code, coefficient: coef } })).body.data.id;
  S.u1 = await mk('F-101', 1.5); S.u2 = await mk('F-102', 2.5); S.u3 = await mk('F-103', 0); // u3 sin coeficiente -> se omite con advertencia
  await api('POST', `/units/${S.u2}/ownerships/transfer`, { ...S.o, body: { personId: S.ownerPerson } });
  const [adm] = await adminQuery(`SELECT id FROM fee_concepts WHERE complex_id = :c AND code = 'ADM'`, { c: S.cx });
  S.adm = adm.id;
  const body = { year: 2026, month: 12, feeConceptId: adm.id, issue: true };
  const noTariff = await api('POST', '/invoices/generate-monthly', { ...S.o, body });
  assert.equal(noTariff.status, 422); // sin tarifa vigente
  await adminExec(`INSERT INTO fee_schedules (complex_id, fee_concept_id, name, valid_from, total_amount) VALUES (:c, :f, 'Cuota 2026', '2026-01-01', 10000000)`, { c: S.cx, f: adm.id });

  const g = await api('POST', '/invoices/generate-monthly', { ...S.o, body });
  assert.equal(g.status, 201); assert.equal(g.body.data.created, 2); assert.equal(g.body.data.skipped, 1);
  assert.equal(g.body.data.totalBilled, '400000.00'); // 1,5% y 2,5% de 10.000.000
  assert.equal(g.body.data.dueDate, '2026-12-10');
  const g2 = await api('POST', '/invoices/generate-monthly', { ...S.o, body });
  assert.equal(g2.body.data.created, 0); // idempotente

  const l = await api('GET', `/invoices?unitId=${S.u1}`, S.o);
  assert.equal(l.body.data[0].status, 'issued'); assert.equal(l.body.data[0].total, '150000.00'); assert.match(l.body.data[0].invoiceNumber, /^FA-\d{6}$/);
  S.inv1 = l.body.data[0].id;
  S.inv2 = (await api('GET', `/invoices?unitId=${S.u2}`, S.o)).body.data[0].id;
});

test('factura manual: ítems con IVA, borrador editable, emitir y no editar después', async () => {
  const c = await api('POST', '/invoices', { ...S.o, body: { unitId: S.u1, invoiceType: 'service', dueDate: '2027-01-31', issueDate: '2026-12-01',
    items: [{ description: 'Cobro daño portón', quantity: 2, unitPrice: 50000, discountAmount: 10000, taxRate: 19 }] } });
  assert.equal(c.status, 201); assert.equal(c.body.data.status, 'draft');
  assert.equal(c.body.data.total, '107100.00'); // (100000-10000) + 19% = 107.100
  const id = c.body.data.id;
  const a = await api('POST', `/invoices/${id}/items`, { ...S.o, body: { description: 'Extra', unitPrice: 1000 } });
  assert.equal(a.body.data.total, '108100.00');
  const rm = await api('DELETE', `/invoices/${id}/items/${a.body.data.invoiceItems.find((i) => i.description === 'Extra').id}`, S.o);
  assert.equal(rm.body.data.total, '107100.00');
  assert.equal((await api('POST', `/invoices/${id}/issue`, S.o)).body.data.status, 'issued');
  assert.equal((await api('PATCH', `/invoices/${id}`, { ...S.o, body: { notes: 'x' } })).status, 409);
  assert.equal((await api('POST', '/invoices', { ...S.o, body: { unitId: S.u1, dueDate: '2020-01-01', issueDate: '2026-12-01', items: [{ description: 'x', unitPrice: 1 }] } })).status, 422);
  S.manual = id;
  await api('POST', `/invoices/${id}/void`, { ...S.o, body: { reason: 'Cobro duplicado' } }); // la dejamos anulada para no ensuciar la cartera
});

test('pagos: parcial, total con saldo a favor, imputación manual y reverso', async () => {
  const p1 = await api('POST', '/payments', { ...S.o, body: { unitId: S.u1, amount: 100000, paymentMethod: 'cash', autoConfirm: true } });
  assert.equal(p1.status, 201); assert.equal(p1.body.data.status, 'confirmed'); assert.equal(p1.body.data.unappliedAmount, '0.00');
  assert.match(p1.body.data.receiptNumber, /^RC-\d{6}$/);
  let inv = (await api('GET', `/invoices/${S.inv1}`, S.o)).body.data;
  assert.equal(inv.status, 'partially_paid'); assert.equal(inv.amountPaid, '100000.00'); assert.equal(inv.balance, '50000.00');

  const p2 = await api('POST', '/payments', { ...S.o, body: { unitId: S.u1, amount: 80000, autoConfirm: true } });
  assert.equal(p2.body.data.unappliedAmount, '30000.00'); // 50.000 cubre la factura, 30.000 quedan a favor
  inv = (await api('GET', `/invoices/${S.inv1}`, S.o)).body.data;
  assert.equal(inv.status, 'paid'); assert.equal(inv.balance, '0.00');
  const st = await api('GET', `/finance/units/${S.u1}/statement`, S.o);
  assert.equal(st.body.data.creditBalance, '30000.00'); assert.equal(st.body.data.openInvoices.length, 0);

  // reverso del 2.º pago: la factura vuelve a tener saldo
  assert.equal((await api('POST', `/payments/${p2.body.data.id}/reverse`, { ...S.o, body: { reason: 'Cheque devuelto' } })).status, 200);
  inv = (await api('GET', `/invoices/${S.inv1}`, S.o)).body.data;
  assert.equal(inv.status, 'partially_paid'); assert.equal(inv.balance, '50000.00');
  assert.equal((await api('POST', `/payments/${p2.body.data.id}/reverse`, { ...S.o, body: { reason: 'Otra vez' } })).status, 409);

  // pago pendiente + imputación manual que excede el saldo = 422; luego correcta
  const p3 = await api('POST', '/payments', { ...S.o, body: { unitId: S.u1, amount: 50000 } });
  assert.equal(p3.body.data.status, 'pending');
  assert.equal((await api('POST', `/payments/${p3.body.data.id}/confirm`, { ...S.o, body: { allocations: [{ invoiceId: S.inv1, amount: 60000 }] } })).status, 422);
  assert.equal((await api('POST', `/payments/${p3.body.data.id}/confirm`, { ...S.o, body: { allocations: [{ invoiceId: S.inv1, amount: 50000 }] } })).status, 200);
  assert.equal((await api('GET', `/invoices/${S.inv1}`, S.o)).body.data.status, 'paid');
  assert.equal((await api('DELETE', `/payments/${p3.body.data.id}`, S.o)).status, 409);

  // anular con pagos aplicados no se permite
  assert.equal((await api('POST', `/invoices/${S.inv1}/void`, { ...S.o, body: { reason: 'Intento inválido' } })).status, 409);
});

test('alcance por vivienda: el propietario solo ve lo suyo; no ve la cartera general', async () => {
  const o = { token: S.ownerTok, complex: S.cx };
  const l = await api('GET', '/invoices', o);
  assert.equal(l.status, 200); assert.equal(l.body.meta.total, 1); assert.equal(l.body.data[0].id, S.inv2);
  assert.equal((await api('GET', `/invoices/${S.inv1}`, o)).status, 404);      // factura de otra vivienda
  assert.equal((await api('GET', `/finance/units/${S.u2}/statement`, o)).status, 200);
  assert.equal((await api('GET', `/finance/units/${S.u1}/statement`, o)).status, 403);
  assert.equal((await api('GET', '/finance/receivables', o)).status, 403);
  assert.equal((await api('POST', '/invoices', { ...o, body: { unitId: S.u2, dueDate: '2027-01-01', items: [{ description: 'x', unitPrice: 1 }] } })).status, 403);
  assert.equal((await api('GET', '/payments', o)).body.meta.total, 0);
});

test('cartera general: ordenada por mora', async () => {
  await adminExec(`UPDATE invoices SET due_date = '2026-01-10', issue_date = '2026-01-01' WHERE id = :id`, { id: S.inv2 });
  const r = await api('GET', '/finance/receivables', S.o);
  assert.equal(r.status, 200); assert.equal(r.body.data[0].unit_code, 'F-102');
  assert.equal(r.body.data[0].overdue_balance, '250000.00'); assert.equal(r.body.data[0].overdue_over_90, '250000.00');
});
