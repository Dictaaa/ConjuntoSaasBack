'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
process.env.NODE_ENV = 'test';
const app = require('../src/app');
const { adminExec, adminQuery, sequelize, adminSequelize } = require('../src/config/database');
const { client, mkUser } = require('./helpers');
const { addDays, zonedToUtc } = require('../src/core/tz');
const { addInterval } = require('../src/core/dates');

const sfx = crypto.randomBytes(3).toString('hex');
let server, api, login; const S = {};
const q = (sql, r) => adminQuery(sql, r);
const code = (res) => res.body.error && res.body.error.code;
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
const person = async (cx, n, ln = null) => (await adminExec(`INSERT INTO persons (complex_id, document_number, first_name, last_name) VALUES (:c, :d, :n, :l) RETURNING id`, { c: cx, d: `${n}${ln || ""}${sfx}`, n, l: ln }))[0].id;

before(async () => {
  server = app.listen(0); ({ api, login } = client(`http://127.0.0.1:${server.address().port}`));
  const [plan] = await q(`SELECT id FROM plans WHERE code = 'professional'`);
  const mkCo = async (n) => {
    const [co] = await adminExec(`INSERT INTO management_companies (slug, legal_name, tax_id) VALUES (:s, :n, :t) RETURNING id`, { s: `k${n}-${sfx}`, n: `Empresa K${n}`, t: `20${n}1${sfx}` });
    await adminExec(`INSERT INTO subscriptions (company_id, plan_id, status) VALUES (:c, :p, 'active')`, { c: co.id, p: plan.id });
    const id = (await adminExec(`INSERT INTO complexes (company_id, slug, name, status) VALUES (:c, :s, :n, 'active') RETURNING id`, { c: co.id, s: `ck${n}-${sfx}`, n: `Conjunto K${n}` }))[0].id;
    return { id, co: co.id };
  };
  const c1 = await mkCo(1), c2 = await mkCo(2); S.cx = c1.id; S.co = c1.co; S.cx2 = c2.id;
  const em = (n) => `k.${n}.${sfx}@test.co`;
  S.PE1 = await person(S.cx, 'Tecnico', 'Uno'); S.PE2 = await person(S.cx, 'Tecnico', 'Dos'); S.PE3 = await person(S.cx, 'Tecnico', 'Tres'); S.PE4 = await person(S.cx, 'Tecnico', 'Cuatro'); S.P1 = await person(S.cx, 'Rosa');
  await mkUser(em('admin'), 'complex_admin', S.cx); S.uE1 = await mkUser(em('e1'), 'employee', S.cx, null, S.PE1); S.uE3 = await mkUser(em('e3'), 'employee', S.cx, null, S.PE3);
  await mkUser(em('r1'), 'resident', S.cx, null, S.P1); await mkUser(em('other'), 'complex_admin', S.cx2);
  S.a = { token: await login(em('admin')), complex: S.cx }; S.e1 = { token: await login(em('e1')), complex: S.cx }; S.e3 = { token: await login(em('e3')), complex: S.cx };
  S.r1 = { token: await login(em('r1')), complex: S.cx }; S.other = { token: await login(em('other')), complex: S.cx2 };
  S.U1 = (await api('POST', '/units', { ...S.a, body: { code: 'K-101', coefficient: 1 } })).body.data.id;
  await adminExec(`INSERT INTO unit_occupancies (complex_id, unit_id, person_id, resident_type) VALUES (:c, :u, :p, 'owner')`, { c: S.cx, u: S.U1, p: S.P1 });
});
after(async () => { server.close(); await sequelize.close(); await adminSequelize.close(); });

const wo = (who, id) => api('GET', `/work-orders/${id}`, who);
const tasksOf = (d) => d.workOrderTasks.map((t) => t.id);

test('proveedores y empleados: validaciones y reglas básicas', async () => {
  const mkP = (taxId, name, extra = {}) => api('POST', '/providers', { ...S.a, body: { taxId, legalName: name, providerType: 'elevator_technician', ...extra } });
  const pa = await mkP(`9001${sfx}`, 'Ascensores del Caribe SAS', { status: 'active' }); assert.equal(pa.status, 201); S.pA = pa.body.data.id;
  assert.equal((await mkP(`9001${sfx}`, 'Duplicado')).status, 409);
  S.pB = (await mkP(`9002${sfx}`, 'Proveedor Vetado', { status: 'blocked' })).body.data.id;
  assert.equal((await api('GET', '/providers?status=active', S.a)).body.meta.total, 1);
  assert.equal((await api('GET', '/providers', S.r1)).status, 403);

  const emp = (personId, codeE, extra = {}) => api('POST', '/employees', { ...S.a, body: { personId, employeeCode: codeE, ...extra } });
  const e1 = await emp(S.PE1, 'EMP-1', { userId: S.uE1 }); assert.equal(e1.status, 201); S.emp1 = e1.body.data.id;
  S.emp2 = (await emp(S.PE2, 'EMP-2')).body.data.id; await emp(S.PE3, 'EMP-3', { userId: S.uE3 });
  S.emp4 = (await emp(S.PE4, 'EMP-4', { employmentStatus: 'suspended' })).body.data.id;
  assert.equal((await emp(S.PE1, 'EMP-9')).status, 409);                                                        // una persona, un empleado
  assert.equal((await emp(S.P1, 'EMP-8', { employmentOrigin: 'outsourced' })).status, 422);                      // tercerizado exige proveedor
  assert.equal((await api('GET', '/employees?search=Dos', S.a)).body.meta.total, 1);
});

test('equipos: QR, referencias del conjunto, normalización y permisos', async () => {
  const cats = (await api('GET', '/maintenance-categories?limit=50', S.a)).body.data; S.cat = Object.fromEntries(cats.map((c) => [c.code, c.id]));
  assert.ok(cats.length >= 12 && S.cat.ASC && S.cat.ELEC);
  const body = { code: 'elv-1', name: 'Ascensor Torre 1', categoryId: S.cat.ASC, providerId: S.pA, brand: 'Otis', warrantyUntil: addDays(today, 20), installationDate: '2022-03-01' };
  const c = await api('POST', '/assets', { ...S.a, body }); assert.equal(c.status, 201);
  assert.equal(c.body.data.code, 'ELV-1'); assert.ok(c.body.data.qrCode.length >= 10); S.asset = c.body.data.id; S.qr = c.body.data.qrCode;
  assert.equal((await api('POST', '/assets', { ...S.a, body })).status, 409);
  assert.equal((await api('POST', '/assets', { ...S.a, body: { ...body, code: 'X-2', categoryId: crypto.randomUUID() } })).status, 404);
  assert.equal((await api('GET', `/assets/by-qr/${S.qr}`, S.e1)).body.data.id, S.asset);                         // el técnico escanea el QR
  assert.equal((await api('GET', '/assets/by-qr/no-existe', S.e1)).status, 404);
  assert.equal((await api('POST', '/assets', { ...S.e1, body: { ...body, code: 'X-3' } })).status, 403);
  assert.equal((await api('GET', '/assets', S.r1)).status, 403);
});

test('planes preventivos: validación, fecha de próximo mantenimiento y por vencer', async () => {
  const plan = (b) => api('POST', '/maintenance-plans', { ...S.a, body: b });
  assert.equal((await plan({ title: 'Sin equipo', intervalValue: 1 })).status, 422);
  assert.equal((await plan({ title: 'Con empleado inactivo', assetId: S.asset, intervalValue: 1, assignedEmployeeId: S.emp4 })).status, 404);
  const p1 = await plan({ title: 'Mantenimiento mensual ascensor', assetId: S.asset, intervalValue: 1, intervalUnit: 'month', startDate: today, advanceNoticeDays: 7, priority: 'medium',
    checklist: ['Revisar cables', 'Lubricar guías', { description: 'Probar frenos' }], assignedEmployeeId: S.emp1, estimatedDurationMinutes: 120 });
  assert.equal(p1.status, 201); assert.equal(p1.body.data.nextDueDate, today); S.plan1 = p1.body.data.id;
  const p2 = await plan({ title: 'Revisión trimestral', assetId: S.asset, intervalValue: 3, intervalUnit: 'month', startDate: addDays(today, 60), advanceNoticeDays: 7 });
  S.plan2 = p2.body.data.id;
  assert.equal((await api('GET', `/assets/${S.asset}`, S.a)).body.data.nextMaintenanceDate, today);               // la más próxima de sus planes
  assert.ok((await api('GET', '/maintenance-plans/due?days=0', S.a)).body.data.some((p) => p.id === S.plan1));
  assert.ok(!(await api('GET', '/maintenance-plans/due?days=0', S.a)).body.data.some((p) => p.id === S.plan2));
});

test('job preventivo: crea la orden del plan vencido una sola vez', async () => {
  const job = require('../src/jobs/generatePreventiveOrders.job'), c = { id: S.cx, company_id: S.co, timezone: 'America/Bogota' };
  const r = await job.runForComplex(c);
  assert.equal(r.created.length, 1);                                                                             // plan 2 aún no toca (faltan 60 días, aviso de 7)
  const l = await api('GET', '/work-orders?orderType=preventive', S.a); assert.equal(l.body.meta.total, 1);
  const w = (await wo(S.a, l.body.data[0].id)).body.data; S.wo1 = w.id;
  assert.match(w.orderNumber, /^OT-\d{6}$/);
  assert.deepEqual([w.status, w.orderType, w.maintenancePlanId, w.workOrderTasks.length], ['assigned', 'preventive', S.plan1, 3]);
  assert.equal(w.workOrderAssignments.length, 1); assert.equal(w.workOrderAssignments[0].role, 'lead');
  assert.equal(new Date(w.scheduledStartAt).toISOString(), zonedToUtc(today, '08:00', 'America/Bogota').toISOString());   // 08:00 hora local
  assert.equal(new Date(w.scheduledEndAt) - new Date(w.scheduledStartAt), 120 * 60000);
  assert.equal((await job.runForComplex(c)).created.length, 0);                                                  // ya hay una orden abierta
  assert.equal(code(await api('POST', `/maintenance-plans/${S.plan1}/generate`, { ...S.a, body: {} })), 'ALREADY_OPEN');
  assert.ok((await q(`SELECT 1 FROM notifications WHERE entity_id = :w AND person_id = :p AND title LIKE 'Se te asignó la orden%'`, { w: S.wo1, p: S.PE1 })).length >= 1);
});

test('técnico: ve solo lo suyo, no ve costos, exige tareas y actualiza el ciclo del plan', async () => {
  assert.equal((await api('GET', '/work-orders', S.e1)).body.meta.total, 1);
  assert.equal((await api('GET', '/work-orders', S.e3)).body.meta.total, 0);
  assert.equal((await wo(S.e3, S.wo1)).status, 404);
  assert.equal((await api('POST', `/work-orders/${S.wo1}/start`, { ...S.e3, body: {} })).status, 404);
  const mine = (await wo(S.e1, S.wo1)).body.data;
  assert.ok(mine.finalCost === undefined && mine.workOrderCosts === undefined && mine.budgetAmount === undefined);   // el técnico no ve costos
  assert.equal((await api('GET', '/work-orders?mine=true', S.e1)).body.meta.total, 1);
  assert.equal((await api('GET', '/work-orders?mine=true', S.a)).body.meta.total, 0);                             // el admin no tiene órdenes propias

  const st = await api('POST', `/work-orders/${S.wo1}/start`, { ...S.e1, body: {} });
  assert.equal(st.body.data.status, 'in_progress'); assert.ok(st.body.data.startedAt);
  assert.equal((await api('GET', `/assets/${S.asset}`, S.a)).body.data.status, 'operational');                    // preventivo: el equipo sigue operando
  const early = await api('POST', `/work-orders/${S.wo1}/complete`, { ...S.e1, body: { acceptPendingTasks: true } });   // el técnico no puede saltarse tareas
  assert.equal(early.status, 422); assert.equal(code(early), 'TASKS_PENDING'); assert.equal(early.body.error.details.length, 3);
  for (const t of tasksOf(mine.workOrderTasks ? mine : (await wo(S.e1, S.wo1)).body.data)) assert.equal((await api('PATCH', `/work-orders/${S.wo1}/tasks/${t}`, { ...S.e1, body: { isCompleted: true } })).status, 200);
  assert.deepEqual((await wo(S.e1, S.wo1)).body.data.progress, { tasksDone: 3, tasksTotal: 3 });
  assert.equal((await api('POST', `/work-orders/${S.wo1}/costs`, { ...S.e1, body: { description: 'Aceite', unitCost: 1000 } })).status, 403);
  assert.equal((await api('POST', `/work-orders/${S.wo1}/assign`, { ...S.e1, body: { providerId: S.pA } })).status, 403);
  const done = await api('POST', `/work-orders/${S.wo1}/complete`, { ...S.e1, body: { completionNotes: 'Todo en orden' } });
  assert.equal(done.body.data.status, 'completed'); assert.ok(done.body.data.completedAt);
  assert.equal((await api('POST', `/work-orders/${S.wo1}/verify`, { ...S.e1, body: {} })).status, 403);

  const next = addInterval(today, 1, 'month');
  const plan = (await api('GET', `/maintenance-plans/${S.plan1}`, S.a)).body.data;
  assert.deepEqual([plan.lastDoneDate, plan.nextDueDate], [today, next]);                                          // el plan avanza un mes
  const asset = (await api('GET', `/assets/${S.asset}`, S.a)).body.data;
  assert.deepEqual([asset.lastMaintenanceDate, asset.nextMaintenanceDate], [today, next < addDays(today, 60) ? next : addDays(today, 60)]);
});

test('costos, proveedor, gasto en finanzas y calificación del proveedor', async () => {
  assert.equal(code(await api('POST', `/work-orders/${S.wo1}/assign`, { ...S.a, body: { providerId: S.pA } })), 'NOT_EDITABLE');   // completada: ya no se reasigna
  await adminExec(`UPDATE work_orders SET assigned_provider_id = :p WHERE id = :w`, { p: S.pA, w: S.wo1 });
  await api('POST', `/work-orders/${S.wo1}/costs`, { ...S.a, body: { costType: 'material', description: 'Cables de acero', quantity: 2, unitCost: 50000 } });
  const c2 = await api('POST', `/work-orders/${S.wo1}/costs`, { ...S.a, body: { costType: 'labor', description: 'Mano de obra especializada', unitCost: 80000, providerId: S.pA } });
  assert.equal(c2.body.data.finalCost, '180000.00');                                                               // lo suma un trigger de la BD
  const extra = await api('POST', `/work-orders/${S.wo1}/costs`, { ...S.a, body: { description: 'Extra', unitCost: 1000 } });
  assert.equal(extra.body.data.finalCost, '181000.00');
  const rm = await api('DELETE', `/work-orders/${S.wo1}/costs/${extra.body.data.workOrderCosts.find((x) => x.description === 'Extra').id}`, S.a);
  assert.equal(rm.body.data.finalCost, '180000.00');

  assert.equal((await api('POST', `/work-orders/${S.wo1}/expense`, { ...S.e1, body: {} })).status, 403);
  const ex = await api('POST', `/work-orders/${S.wo1}/expense`, { ...S.a, body: {} });
  assert.equal(ex.status, 201); assert.match(ex.body.data.expense.expenseNumber, /^GA-\d{6}$/); assert.equal(ex.body.data.expense.subtotal, '180000.00');
  const [e] = await q(`SELECT provider_id, work_order_id, status, total FROM expenses WHERE id = :i`, { i: ex.body.data.expense.id });
  assert.deepEqual([e.provider_id, e.work_order_id, e.status, Number(e.total)], [S.pA, S.wo1, 'draft', 180000]);
  assert.equal(code(await api('POST', `/work-orders/${S.wo1}/expense`, { ...S.a, body: {} })), 'HAS_EXPENSE');

  const v = await api('POST', `/work-orders/${S.wo1}/verify`, { ...S.a, body: { satisfactionRating: 4, notes: 'Buen trabajo' } });
  assert.equal(v.body.data.status, 'verified'); assert.ok(v.body.data.verifiedAt);
  const prov = (await api('GET', `/providers/${S.pA}`, S.a)).body.data;
  assert.deepEqual([prov.ratingAvg, prov.ratingCount], ['4.00', 1]);                                               // trigger de la BD
  assert.equal((await api('GET', `/providers/${S.pA}/ratings`, S.a)).body.data.length, 1);
  assert.equal((await api('POST', `/work-orders/${S.wo1}/costs`, { ...S.a, body: { description: 'Tarde', unitCost: 1 } })).status, 409);
  assert.equal(code(await api('POST', `/work-orders/${S.wo1}/cancel`, { ...S.a, body: { reason: 'Intento tardío' } })), 'INVALID_TRANSITION');
  assert.equal(code(await api('POST', `/work-orders/${S.wo1}/rework`, { ...S.a, body: { reason: 'Reproceso tardío' } })), 'INVALID_TRANSITION');
});

test('correctivo: solicitud → aprobación → orden → equipo en mantenimiento → cierre', async () => {
  const r = await api('POST', '/maintenance-requests', { ...S.a, body: { title: 'Ascensor se detiene en piso 3', assetId: S.asset, priority: 'urgent', categoryId: S.cat.ASC } });
  assert.equal(r.status, 201); assert.match(r.body.data.requestNumber, /^SM-\d{6}$/); assert.equal(r.body.data.status, 'open'); const rid = r.body.data.id;
  assert.equal(code(await api('POST', `/maintenance-requests/${rid}/convert`, { ...S.a, body: {} })), 'NOT_APPROVED');
  assert.equal((await api('POST', `/maintenance-requests/${rid}/approve`, { ...S.e1, body: {} })).status, 403);
  assert.equal((await api('POST', `/maintenance-requests/${rid}/approve`, { ...S.a, body: {} })).body.data.status, 'approved');
  assert.equal((await api('POST', `/maintenance-requests/${rid}/approve`, { ...S.a, body: {} })).status, 409);
  const cv = await api('POST', `/maintenance-requests/${rid}/convert`, { ...S.a, body: { assignees: [{ employeeId: S.emp1 }], budgetAmount: 100000, tasks: ['Diagnosticar la falla'] } });
  assert.equal(cv.status, 201); const w = cv.body.data.workOrder; S.wo2 = w.id;
  assert.deepEqual([w.orderType, w.status, w.priority, w.maintenanceRequestId, w.categoryId], ['corrective', 'assigned', 'urgent', rid, S.cat.ASC]);
  assert.equal(cv.body.data.request.status, 'converted');
  assert.equal(code(await api('POST', `/maintenance-requests/${rid}/convert`, { ...S.a, body: {} })), 'NOT_APPROVED');   // no se convierte dos veces

  await api('POST', `/work-orders/${S.wo2}/start`, { ...S.e1, body: {} });
  assert.equal((await api('GET', `/assets/${S.asset}`, S.a)).body.data.status, 'under_maintenance');                // averiado mientras se repara
  await api('PATCH', `/work-orders/${S.wo2}/tasks/${tasksOf((await wo(S.e1, S.wo2)).body.data)[0]}`, { ...S.e1, body: { isCompleted: true } });
  await api('POST', `/work-orders/${S.wo2}/complete`, { ...S.e1, body: {} });
  assert.equal((await api('GET', `/assets/${S.asset}`, S.a)).body.data.status, 'operational');
  const c = await api('POST', `/work-orders/${S.wo2}/costs`, { ...S.a, body: { description: 'Motor de tracción', unitCost: 150000 } });
  assert.equal(c.body.data.overBudget, true);                                                                      // 150.000 > presupuesto 100.000
  assert.equal((await api('POST', `/work-orders/${S.wo2}/verify`, { ...S.a, body: { satisfactionRating: 5 } })).body.data.status, 'verified');
  assert.equal((await api('GET', `/maintenance-requests/${rid}`, S.a)).body.data.status, 'closed');
});

test('ciclo con PQRS: el ticket se vuelve solicitud y quien reportó es avisado al completarse', async () => {
  const t = await api('POST', '/pqrs', { ...S.r1, body: { requestType: 'damage_report', subject: 'Luz del pasillo quemada', description: 'La luz del piso 2 no enciende', unitId: S.U1 } });
  const tid = t.body.data.id;
  assert.equal((await api('POST', `/pqrs/${tid}/maintenance-request`, { ...S.r1, body: {} })).status, 403);
  const mr = await api('POST', `/pqrs/${tid}/maintenance-request`, { ...S.a, body: { categoryId: S.cat.ELEC } });
  assert.equal(mr.status, 201); assert.deepEqual([mr.body.data.status, mr.body.data.pqrsRequestId], ['approved', tid]);
  const tk = (await api('GET', `/pqrs/${tid}`, S.a)).body.data; assert.deepEqual([tk.maintenanceRequestId, tk.status], [mr.body.data.id, 'in_progress']);
  assert.equal(code(await api('POST', `/pqrs/${tid}/maintenance-request`, { ...S.a, body: {} })), 'ALREADY_LINKED');
  assert.ok((await q(`SELECT 1 FROM notifications WHERE entity_id = :t AND person_id = :p AND title LIKE '%pasó a mantenimiento%'`, { t: tid, p: S.P1 })).length >= 1);

  const w = (await api('POST', `/maintenance-requests/${mr.body.data.id}/convert`, { ...S.a, body: { assignees: [{ employeeId: S.emp1 }] } })).body.data.workOrder;
  await api('POST', `/work-orders/${w.id}/start`, { ...S.e1, body: {} }); await api('POST', `/work-orders/${w.id}/complete`, { ...S.e1, body: {} });
  const view = (await api('GET', `/pqrs/${tid}`, S.r1)).body.data;                                                // el residente ve el aviso en su ticket
  assert.ok(view.comments.some((c) => c.body.includes(w.orderNumber) && !c.isInternal));
  assert.ok((await q(`SELECT 1 FROM notifications WHERE entity_id = :w AND person_id = :p AND title = 'Tu reporte fue atendido'`, { w: w.id, p: S.P1 })).length >= 1);
  await api('POST', `/work-orders/${w.id}/verify`, { ...S.a, body: {} });
  assert.equal((await api('GET', '/work-orders', S.r1)).status, 403);
});

test('asignación, pausa, reproceso y cancelaciones', async () => {
  const d = await api('POST', '/work-orders', { ...S.a, body: { title: 'Cambiar bombillas del sótano', orderType: 'improvement' } });
  assert.equal(d.body.data.status, 'draft'); const id = d.body.data.id;
  assert.equal(code(await api('POST', `/work-orders/${id}/start`, { ...S.a, body: {} })), 'NOT_ASSIGNED');
  assert.equal((await api('POST', `/work-orders/${id}/schedule`, { ...S.a, body: { scheduledStartAt: '2030-01-02T10:00:00Z', scheduledEndAt: '2030-01-01T10:00:00Z' } })).status, 400);
  assert.equal((await api('POST', `/work-orders/${id}/schedule`, { ...S.a, body: { scheduledStartAt: '2030-01-02T10:00:00Z', scheduledEndAt: '2030-01-02T12:00:00Z' } })).body.data.status, 'scheduled');
  assert.equal(code(await api('POST', `/work-orders/${id}/assign`, { ...S.a, body: { assignees: [{ employeeId: S.emp4 }] } })), 'EMPLOYEE_NOT_ACTIVE');
  assert.equal(code(await api('POST', `/work-orders/${id}/assign`, { ...S.a, body: { providerId: S.pB } })), 'PROVIDER_NOT_ACTIVE');          // proveedor vetado
  const a2 = await api('POST', `/work-orders/${id}/assign`, { ...S.a, body: { assignees: [{ employeeId: S.emp1 }, { employeeId: S.emp2 }] } });
  assert.equal(a2.body.data.status, 'assigned'); assert.deepEqual(a2.body.data.workOrderAssignments.map((x) => x.role).sort(), ['assistant', 'lead']);
  assert.equal((await api('POST', `/work-orders/${id}/assign`, { ...S.a, body: { assignees: [{ employeeId: S.emp2 }] } })).body.data.workOrderAssignments.length, 1);   // reemplaza

  await api('POST', `/work-orders/${id}/tasks`, { ...S.a, body: { description: 'Comprar bombillas LED' } });
  await api('POST', `/work-orders/${id}/start`, { ...S.a, body: {} });
  const pz = await api('POST', `/work-orders/${id}/pause`, { ...S.a, body: { reason: 'Falta repuesto' } });
  assert.equal(pz.body.data.status, 'on_hold'); assert.match(pz.body.data.description, /Falta repuesto/);
  assert.equal(code(await api('POST', `/work-orders/${id}/complete`, { ...S.a, body: {} })), 'INVALID_TRANSITION');   // en pausa no se completa
  await api('POST', `/work-orders/${id}/resume`, { ...S.a, body: {} });
  assert.equal(code(await api('POST', `/work-orders/${id}/complete`, { ...S.a, body: {} })), 'TASKS_PENDING');
  assert.equal((await api('POST', `/work-orders/${id}/complete`, { ...S.a, body: { acceptPendingTasks: true } })).body.data.status, 'completed');   // la administración sí puede
  const rw = await api('POST', `/work-orders/${id}/rework`, { ...S.a, body: { reason: 'Quedaron dos bombillas sin cambiar' } });
  assert.deepEqual([rw.body.data.status, rw.body.data.completedAt], ['in_progress', null]);

  const draft = (await api('POST', '/work-orders', { ...S.a, body: { title: 'Orden borrador a eliminar' } })).body.data.id;
  assert.equal((await api('DELETE', `/work-orders/${draft}`, S.a)).status, 204);
  assert.equal(code(await api('DELETE', `/work-orders/${id}`, S.a)), 'NOT_DRAFT');

  // cancelar una orden que viene de solicitud: la solicitud vuelve a quedar aprobada para convertirla de nuevo
  const rq = (await api('POST', '/maintenance-requests', { ...S.a, body: { title: 'Puerta del parqueadero no abre', priority: 'high' } })).body.data.id;
  await api('POST', `/maintenance-requests/${rq}/approve`, { ...S.a, body: {} });
  const w = (await api('POST', `/maintenance-requests/${rq}/convert`, { ...S.a, body: {} })).body.data.workOrder;
  assert.equal((await api('POST', `/work-orders/${w.id}/cancel`, { ...S.a, body: { reason: 'Se arregló solo' } })).body.data.status, 'cancelled');
  assert.equal((await api('GET', `/maintenance-requests/${rq}`, S.a)).body.data.status, 'approved');
  assert.equal((await api('POST', `/maintenance-requests/${rq}/convert`, { ...S.a, body: {} })).status, 201);

  // cancelar una preventiva saltando el ciclo del plan para que no se regenere
  const gen = await api('POST', `/maintenance-plans/${S.plan2}/generate`, { ...S.a, body: {} });
  assert.equal(gen.status, 201); assert.equal(gen.body.data.status, 'scheduled');                                  // plan 2 sin empleado: queda programada
  const before = (await api('GET', `/maintenance-plans/${S.plan2}`, S.a)).body.data.nextDueDate;
  await api('POST', `/work-orders/${gen.body.data.id}/cancel`, { ...S.a, body: { reason: 'Se reprograma el ciclo', advancePlan: true } });
  assert.equal((await api('GET', `/maintenance-plans/${S.plan2}`, S.a)).body.data.nextDueDate, addInterval(before, 3, 'month'));
  const open = (await api('POST', '/work-orders', { ...S.a, body: { title: 'Revisión pendiente del ascensor', assetId: S.asset } })).body.data.id;
  assert.equal(code(await api('DELETE', `/assets/${S.asset}`, S.a)), 'HAS_OPEN_WORK_ORDERS');                     // hay una orden abierta sobre el equipo
  await api('DELETE', `/work-orders/${open}`, S.a);
});

test('atrasadas, indicadores, alertas e historial del equipo', async () => {
  const od = (await api('POST', '/work-orders', { ...S.a, body: { title: 'Orden atrasada', scheduledStartAt: '2030-01-01T10:00:00Z', scheduledEndAt: '2030-01-01T12:00:00Z' } })).body.data.id;
  await adminExec(`UPDATE work_orders SET scheduled_start_at = now() - interval '3 days', scheduled_end_at = now() - interval '2 days' WHERE id = :id`, { id: od });
  const l = await api('GET', '/work-orders?overdue=true', S.a);
  assert.ok(l.body.data.some((x) => x.id === od && x.isOverdue === true));

  await api('POST', '/maintenance-plans', { ...S.a, body: { title: 'Plan atrasado de la planta eléctrica', assetId: S.asset, intervalValue: 6, intervalUnit: 'month', startDate: addDays(today, -1) } });
  const al = (await api('GET', '/maintenance/alerts?days=90', S.a)).body.data;
  assert.ok(al.plansOverdue.some((p) => p.title.startsWith('Plan atrasado'))); assert.ok(al.plansDue.length >= 1);
  assert.ok(al.warrantiesExpiring.some((x) => x.code === 'ELV-1')); assert.ok(al.workOrdersOverdue >= 1);
  assert.equal((await api('GET', '/maintenance/alerts', S.e1)).status, 200);                                       // el técnico también ve alertas
  assert.equal((await api('GET', '/maintenance/alerts', S.r1)).status, 403);

  const st = (await api('GET', '/maintenance/stats', S.a)).body.data;
  assert.ok(st.total >= 6 && st.done >= 3 && st.preventive >= 1 && st.corrective >= 2 && st.overdue >= 1);
  assert.equal(typeof st.mttrHours, 'number'); assert.ok(Number(st.totalCost) >= 330000);
  assert.ok(st.costByCategory.length >= 1 && st.byStatus.length >= 3);
  assert.equal(st.topAssetsByCost[0].code, 'ELV-1'); assert.ok(st.monthlyCost.length >= 1);
  assert.ok(st.preventivePct > 0 && st.preventivePct < 100);
  assert.equal((await api('GET', '/maintenance/stats', S.e1)).status, 403);

  const h = (await api('GET', `/assets/${S.asset}/history`, S.a)).body.data;
  assert.equal(h.summary.completed, 2);                                                                            // preventiva (180.000) + correctiva (150.000); la del ciclo PQRS no era de este equipo
  assert.equal(h.summary.totalCost, '330000.00');
  assert.ok(h.interventions.length >= 3 && h.summary.preventive >= 1 && h.summary.corrective >= 1);
});

test('aislamiento: otro conjunto no ve equipos, órdenes ni solicitudes', async () => {
  assert.equal((await api('GET', '/work-orders', { token: S.other.token, complex: S.cx })).body.error.code, 'NO_MEMBERSHIP');
  assert.equal((await api('GET', '/work-orders', S.other)).body.meta.total, 0);
  assert.equal((await wo(S.other, S.wo1)).status, 404);
  assert.equal((await api('GET', `/assets/${S.asset}`, S.other)).status, 404);
  assert.equal((await api('GET', `/assets/by-qr/${S.qr}`, S.other)).status, 404);
  assert.equal((await api('GET', '/maintenance-requests', S.other)).body.meta.total, 0);
  assert.equal((await api('GET', '/providers', S.other)).body.meta.total, 0);
  assert.equal((await api('GET', '/maintenance/alerts', S.other)).body.data.plansDue.length, 0);
});
