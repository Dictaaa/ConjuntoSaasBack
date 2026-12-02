'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
process.env.NODE_ENV = 'test';
const app = require('../src/app');
const { adminExec, adminQuery, sequelize, adminSequelize } = require('../src/config/database');
const { client, mkUser } = require('./helpers');
const { addDays, dowOf } = require('../src/core/tz');

const sfx = crypto.randomBytes(3).toString('hex');
let server, api, login; const S = {};
const q = (sql, r) => adminQuery(sql, r);
const code = (res) => res.body.error && res.body.error.code;

// Fechas: el día 10 del mes siguiente (hora de Bogotá, UTC-5 sin horario de verano)
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
const [Y, M] = today.split('-').map(Number);
const D0 = `${M === 12 ? Y + 1 : Y}-${String(M === 12 ? 1 : M + 1).padStart(2, '0')}-10`;
const D = (n) => addDays(D0, n);
const at = (date, hm) => `${date}T${hm}:00-05:00`;
const slot = (date, a, b, extra = {}) => ({ startsAt: at(date, a), endsAt: at(date, b), ...extra });
const hoursFromNow = (h) => new Date(Math.ceil((Date.now() + h * 3600e3) / 3600e3) * 3600e3);
const person = async (cx, n) => (await adminExec(`INSERT INTO persons (complex_id, document_number, first_name) VALUES (:c, :d, :n) RETURNING id`, { c: cx, d: `${n}${sfx}`, n }))[0].id;

before(async () => {
  server = app.listen(0); ({ api, login } = client(`http://127.0.0.1:${server.address().port}`));
  const [plan] = await q(`SELECT id FROM plans WHERE code = 'professional'`);
  const mkCo = async (n) => {
    const [co] = await adminExec(`INSERT INTO management_companies (slug, legal_name, tax_id) VALUES (:s, :n, :t) RETURNING id`, { s: `r${n}-${sfx}`, n: `Empresa R${n}`, t: `50${n}1${sfx}` });
    await adminExec(`INSERT INTO subscriptions (company_id, plan_id, status) VALUES (:c, :p, 'active')`, { c: co.id, p: plan.id });
    return (await adminExec(`INSERT INTO complexes (company_id, slug, name, status) VALUES (:c, :s, :n, 'active') RETURNING id`, { c: co.id, s: `cr${n}-${sfx}`, n: `Conjunto R${n}` }))[0].id;
  };
  S.cx = await mkCo(1); S.cx2 = await mkCo(2);
  const em = (n) => `r.${n}.${sfx}@test.co`;
  S.P1 = await person(S.cx, 'Rosa'); S.P2 = await person(S.cx, 'Sofía');
  await mkUser(em('admin'), 'complex_admin', S.cx); await mkUser(em('r1'), 'resident', S.cx, null, S.P1); await mkUser(em('r2'), 'resident', S.cx, null, S.P2); await mkUser(em('other'), 'complex_admin', S.cx2);
  S.a = { token: await login(em('admin')), complex: S.cx }; S.r1 = { token: await login(em('r1')), complex: S.cx }; S.r2 = { token: await login(em('r2')), complex: S.cx };
  S.other = { token: await login(em('other')), complex: S.cx2 };
  S.U1 = (await api('POST', '/units', { ...S.a, body: { code: 'R-101', coefficient: 1 } })).body.data.id;
  S.U2 = (await api('POST', '/units', { ...S.a, body: { code: 'R-102', coefficient: 1 } })).body.data.id;
  for (const [u, p] of [[S.U1, S.P1], [S.U2, S.P2]]) await adminExec(`INSERT INTO unit_occupancies (complex_id, unit_id, person_id, resident_type) VALUES (:c, :u, :p, 'owner')`, { c: S.cx, u, p });
});
after(async () => { server.close(); await sequelize.close(); await adminSequelize.close(); });

const book = (who, areaId, unitId, a, b, extra = {}) => api('POST', '/reservations', { ...who, body: { commonAreaId: areaId, unitId, ...a, ...b, ...extra } });

test('zonas comunes: configuración, horario semanal, restricciones y bloqueos', async () => {
  const body = { code: 'salon', name: 'Salón social', areaType: 'social_hall', capacityMax: 40, requiresApproval: true, reservationFee: 100000, depositAmount: 200000,
    slotMinutes: 60, minBookingMinutes: 60, maxBookingMinutes: 240, minAdvanceHours: 24, maxAdvanceDays: 60, maxReservationsPerUnitMonth: 2, cancellationDeadlineHours: 48 };
  const c = await api('POST', '/common-areas', { ...S.a, body });
  assert.equal(c.status, 201); assert.equal(c.body.data.code, 'SALON'); S.salon = c.body.data.id;
  assert.equal((await api('POST', '/common-areas', { ...S.a, body })).status, 409);
  assert.equal((await api('POST', '/common-areas', { ...S.r1, body: { ...body, code: 'X' } })).status, 403);
  assert.equal((await api('GET', '/common-areas', S.r1)).status, 200);                                   // el residente consulta el catálogo

  const days = [1, 2, 3, 4, 5, 6, 7].map((d) => ({ dayOfWeek: d, openTime: '08:00', closeTime: '22:00' }));
  assert.equal((await api('PUT', `/common-areas/${S.salon}/schedules`, { ...S.a, body: { schedules: [{ dayOfWeek: 1, openTime: '10:00', closeTime: '09:00' }] } })).status, 400);
  assert.equal((await api('PUT', `/common-areas/${S.salon}/schedules`, { ...S.a, body: { schedules: days } })).body.data.length, 7);
  assert.equal((await api('PUT', `/common-areas/${S.salon}/schedules`, { ...S.a, body: { schedules: days } })).status, 200); // reemplazable
  await api('PUT', `/common-areas/${S.salon}/restrictions`, { ...S.a, body: { restrictions: [{ restrictionKey: 'max_attendees', value: 30 }] } });
  const bl = await api('POST', `/common-areas/${S.salon}/blackouts`, { ...S.a, body: { startsAt: at(D(3), '00:00'), endsAt: at(D(4), '00:00'), reason: 'Mantenimiento' } });
  assert.equal(bl.status, 201);
  assert.equal((await api('GET', `/common-areas/${S.salon}`, S.a)).body.data.commonAreaSchedules.length, 7);
  const av = await api('GET', `/common-areas/${S.salon}/availability?date=${D(5)}`, S.r1);
  assert.deepEqual(av.body.data.open, { from: '08:00', to: '22:00' });
  assert.deepEqual(av.body.data.freeSlots.map((s) => [s.localFrom, s.localTo]), [['08:00', '22:00']]);
  assert.equal((await api('GET', `/common-areas/${S.salon}/availability?date=${D(3)}`, S.r1)).body.data.freeSlots.length, 0); // día bloqueado
});

test('reservar: cada regla rechaza con su código', async () => {
  const U1 = S.U1;
  const fail = async (status, c, res) => { assert.equal(res.status, status, JSON.stringify(res.body)); assert.equal(code(res), c); };
  await fail(422, 'IN_THE_PAST', await book(S.r1, S.salon, U1, { startsAt: new Date(Date.now() - 3600e3).toISOString() }, { endsAt: new Date(Date.now() + 3600e3).toISOString() }));
  await fail(422, 'TOO_SOON', await book(S.r1, S.salon, U1, { startsAt: hoursFromNow(2).toISOString() }, { endsAt: hoursFromNow(3).toISOString() }));
  await fail(422, 'TOO_FAR', await book(S.r1, S.salon, U1, { startsAt: new Date(Date.now() + 90 * 864e5).toISOString() }, { endsAt: new Date(Date.now() + 90 * 864e5 + 36e5).toISOString() }));
  await fail(422, 'TOO_SHORT', await book(S.r1, S.salon, U1, slot(D(6), '10:00', '10:30'), {}));
  await fail(422, 'TOO_LONG', await book(S.r1, S.salon, U1, slot(D(6), '10:00', '15:00'), {}));
  await fail(422, 'BAD_SLOT', await book(S.r1, S.salon, U1, slot(D(6), '10:30', '12:30'), {}));
  await fail(409, 'AREA_BLACKOUT', await book(S.r1, S.salon, U1, slot(D(3), '10:00', '12:00'), {}));
  await fail(422, 'OUTSIDE_SCHEDULE', await book(S.r1, S.salon, U1, slot(D(6), '07:00', '09:00'), {}));
  await fail(422, 'OUTSIDE_SCHEDULE', await book(S.r1, S.salon, U1, slot(D(6), '21:00', '23:00'), {}));
  await fail(422, 'SPANS_DAYS', await book(S.r1, S.salon, U1, { startsAt: at(D(6), '21:00') }, { endsAt: at(D(7), '01:00') }));
  await fail(422, 'RESTRICTION', await book(S.r1, S.salon, U1, slot(D(6), '10:00', '12:00'), { attendeesCount: 31 }));
  await fail(422, 'OVER_CAPACITY', await book(S.r1, S.salon, U1, slot(D(6), '10:00', '12:00'), { attendeesCount: 45 }));
  await fail(403, 'NOT_YOUR_UNIT', await book(S.r1, S.salon, S.U2, slot(D(6), '10:00', '12:00'), {}));
});

test('reservar: cruces, huecos libres, anonimato y tope mensual', async () => {
  const ok = await book(S.r1, S.salon, S.U1, slot(D(5), '18:00', '22:00'), { attendeesCount: 25, purpose: 'Cumpleaños' });
  assert.equal(ok.status, 201); const r = ok.body.data; S.res1 = r.id;
  assert.deepEqual([r.status, r.feeAmount, r.depositAmount, r.depositStatus, r.invoiceId, r.requestedByPersonId], ['pending', '100000.00', '200000.00', 'pending', null, S.P1]);
  assert.match(r.reservationNumber, /^RES-\d{6}$/);

  assert.equal(code(await book(S.r2, S.salon, S.U2, slot(D(5), '20:00', '22:00'), {})), 'AREA_NOT_AVAILABLE');            // se cruza
  const adj = await book(S.r2, S.salon, S.U2, slot(D(5), '14:00', '18:00'), {});                                              // contigua: permitida
  assert.equal(adj.status, 201); S.res2 = adj.body.data.id;

  const resView = (await api('GET', `/common-areas/${S.salon}/availability?date=${D(5)}`, S.r1)).body.data;
  assert.deepEqual(resView.freeSlots.map((s) => [s.localFrom, s.localTo]), [['08:00', '14:00']]);
  assert.equal(resView.reservations.length, 2); assert.ok(resView.reservations.every((x) => x.unit === undefined));      // anónimo
  assert.ok((await api('GET', `/common-areas/${S.salon}/availability?date=${D(5)}`, S.a)).body.data.reservations.some((x) => x.unit === 'R-101')); // personal ve vivienda

  const second = await book(S.r1, S.salon, S.U1, slot(D(7), '10:00', '12:00'), {});
  assert.equal(second.status, 201); S.res1b = second.body.data.id;
  assert.equal(code(await book(S.r1, S.salon, S.U1, slot(D(8), '10:00', '12:00'), {})), 'MONTHLY_LIMIT');                // 2 por mes
  assert.equal((await book(S.r2, S.salon, S.U2, slot(D(8), '10:00', '12:00'), {})).status, 201);                           // otra vivienda sí
  const day = await api('GET', `/reservations?commonAreaId=${S.salon}&from=${D(5)}&to=${D(5)}`, S.a);
  assert.equal(day.body.meta.total, 2);
  assert.equal((await api('GET', `/reservations?from=${D(6)}&to=${D(6)}`, S.a)).body.meta.total, 0);
});

test('aprobación: solo personal, factura automática, notificación y liberación al rechazar', async () => {
  assert.equal((await api('POST', `/reservations/${S.res1}/approve`, { ...S.r1, body: {} })).status, 403);
  const ap = await api('POST', `/reservations/${S.res1}/approve`, { ...S.a, body: {} });
  assert.equal(ap.body.data.status, 'approved'); assert.ok(ap.body.data.invoiceId); assert.ok(ap.body.data.approvedAt);
  const [inv] = await q(`SELECT invoice_type, status, total, unit_id, billed_person_id, due_date::text AS due FROM invoices WHERE id = :i`, { i: ap.body.data.invoiceId });
  assert.deepEqual([inv.invoice_type, inv.status, Number(inv.total), inv.unit_id, inv.billed_person_id, inv.due], ['service', 'issued', 100000, S.U1, S.P1, D(5)]);
  const [it] = await q(`SELECT fc.code FROM invoice_items i JOIN fee_concepts fc ON fc.id = i.fee_concept_id WHERE i.invoice_id = :i`, { i: ap.body.data.invoiceId });
  assert.equal(it.code, 'RESV');
  assert.ok((await q(`SELECT 1 FROM notifications WHERE entity_id = :r AND person_id = :p AND title = 'Reserva aprobada'`, { r: S.res1, p: S.P1 })).length === 1);
  assert.equal((await api('POST', `/reservations/${S.res1}/approve`, { ...S.a, body: {} })).status, 409);

  const rj = await api('POST', `/reservations/${S.res2}/reject`, { ...S.a, body: { reason: 'Evento privado de la administración' } });
  assert.equal(rj.body.data.status, 'rejected');
  const av = (await api('GET', `/common-areas/${S.salon}/availability?date=${D(5)}`, S.r2)).body.data;
  assert.deepEqual(av.freeSlots.map((s) => [s.localFrom, s.localTo]), [['08:00', '18:00']]);                                // el rechazo libera el horario
});

test('uso: depósito, ingreso/salida, daños (cobro, descuento del depósito, condonación) y calificación', async () => {
  assert.equal(code(await api('POST', `/reservations/${S.res1}/deposit`, { ...S.a, body: { status: 'refunded' } })), 'BAD_DEPOSIT_TRANSITION');
  assert.equal((await api('POST', `/reservations/${S.res1}/deposit`, { ...S.a, body: { status: 'paid' } })).body.data.depositStatus, 'paid');
  assert.equal((await api('POST', `/reservations/${S.res1}/deposit`, { ...S.a, body: { status: 'paid' } })).status, 409);

  assert.equal((await api('POST', `/reservations/${S.res2}/check-in`, { ...S.a, body: {} })).status, 409);                  // rechazada
  assert.equal((await api('POST', `/reservations/${S.res1}/check-in`, { ...S.r1, body: {} })).status, 403);
  assert.equal((await api('POST', `/reservations/${S.res1}/check-in`, { ...S.a, body: {} })).body.data.status, 'in_use');
  assert.equal((await api('POST', `/reservations/${S.res1}/rate`, { ...S.r1, body: { rating: 5 } })).status, 409);          // aún no completada
  assert.equal((await api('POST', `/reservations/${S.res1}/check-out`, { ...S.a, body: {} })).body.data.status, 'completed');

  const dmg = (d, c) => api('POST', `/reservations/${S.res1}/damages`, { ...S.a, body: { description: d, estimatedCost: c } });
  assert.equal((await api('POST', `/reservations/${S.res1}/damages`, { ...S.r1, body: { description: 'Algo se dañó' } })).status, 403);
  await dmg('Mesa rota', 150000); await dmg('Vidrio roto en ventana', 60000); const last = await dmg('Mancha en la pared', 10000);
  const [d1, d2, d3] = last.body.data.reservationDamages.sort((a, b) => a.estimatedCost - b.estimatedCost).reverse();
  const res = (d, body) => api('POST', `/reservations/${S.res1}/damages/${d.id}/resolve`, { ...S.a, body });

  const r1 = await res(d1, { action: 'retain_deposit', finalCost: 150000 });                                                  // descuenta 150.000 de 200.000
  assert.equal(r1.body.data.depositStatus, 'partially_refunded');
  assert.equal(r1.body.data.reservationDamages.find((x) => x.id === d1.id).chargedAmount, '150000.00');
  const r2 = await res(d2, { action: 'charge', chargedAmount: 60000 });
  const invId = r2.body.data.reservationDamages.find((x) => x.id === d2.id).invoiceId;
  const [dinv] = await q(`SELECT i.total, fc.code FROM invoices i JOIN invoice_items it ON it.invoice_id = i.id JOIN fee_concepts fc ON fc.id = it.fee_concept_id WHERE i.id = :i`, { i: invId });
  assert.deepEqual([Number(dinv.total), dinv.code], [60000, 'DANO']);
  assert.equal(code(await res(d2, { action: 'waive' })), 'DAMAGE_RESOLVED');
  assert.equal((await res(d3, { action: 'waive' })).body.data.reservationDamages.find((x) => x.id === d3.id).status, 'waived');

  assert.equal((await api('POST', `/reservations/${S.res1}/rate`, { ...S.r2, body: { rating: 4 } })).status, 404);           // no es su reserva
  assert.equal((await api('POST', `/reservations/${S.res1}/rate`, { ...S.r1, body: { rating: 5 } })).body.data.rating, 5);
  assert.equal((await api('PUT', `/reservations/${S.res1}/guests`, { ...S.r1, body: { guests: [{ fullName: 'Ana' }] } })).status, 409); // ya pasó
});

test('cancelación: anula la factura sin pagos, avisa si ya pagó y respeta el plazo', async () => {
  const guests = await api('PUT', `/reservations/${S.res1b}/guests`, { ...S.r1, body: { guests: [{ fullName: 'Ana Gómez', documentNumber: '1' }, { fullName: 'Beto Ruiz' }] } });
  assert.equal(guests.body.data.reservationGuests.length, 2);
  const ap = await api('POST', `/reservations/${S.res1b}/approve`, { ...S.a, body: {} });
  const cn = await api('POST', `/reservations/${S.res1b}/cancel`, { ...S.r1, body: { reason: 'Cambio de planes' } });
  assert.equal(cn.body.data.status, 'cancelled'); assert.equal(cn.body.data.invoiceRefundPending, false);
  assert.equal((await q(`SELECT status FROM invoices WHERE id = :i`, { i: ap.body.data.invoiceId }))[0].status, 'void');
  assert.equal((await api('POST', `/reservations/${S.res1b}/cancel`, { ...S.r1, body: { reason: 'Otra vez' } })).status, 409);

  // reserva ya pagada: queda cancelada pero la factura se conserva y se avisa
  const b = await book(S.r1, S.salon, S.U1, slot(D(9), '10:00', '12:00'), {});
  const bap = await api('POST', `/reservations/${b.body.data.id}/approve`, { ...S.a, body: {} });
  const pay = await api('POST', '/payments', { ...S.a, body: { unitId: S.U1, amount: 100000 } });
  await api('POST', `/payments/${pay.body.data.id}/confirm`, { ...S.a, body: { allocations: [{ invoiceId: bap.body.data.invoiceId, amount: 100000 }] } }); // imputación explícita a ESTA factura
  const paid = await api('POST', `/reservations/${b.body.data.id}/cancel`, { ...S.r1, body: { reason: 'Ya no puedo' } });
  assert.equal(paid.body.data.invoiceRefundPending, true);
  assert.equal((await q(`SELECT status FROM invoices WHERE id = :i`, { i: bap.body.data.invoiceId }))[0].status, 'paid');
});

test('zona con aforo (gimnasio): cupos simultáneos y plazo de cancelación', async () => {
  const g = await api('POST', '/common-areas', { ...S.a, body: { code: 'gym', name: 'Gimnasio', areaType: 'gym', capacityMax: 10, allowsConcurrentBookings: true,
    requiresApproval: false, slotMinutes: 60, minAdvanceHours: 1, cancellationDeadlineHours: 48 } });
  S.gym = g.body.data.id;                                                                                                       // sin horario = abierta todo el día
  const s = hoursFromNow(30), e = new Date(+s + 3600e3), at1 = { startsAt: s.toISOString() }, to1 = { endsAt: e.toISOString() };
  const a = await book(S.r1, S.gym, S.U1, at1, to1, { attendeesCount: 6 });
  assert.equal(a.status, 201); assert.deepEqual([a.body.data.status, a.body.data.invoiceId, a.body.data.depositStatus], ['approved', null, 'not_required']); // sin aprobación ni cobro
  assert.equal(code(await book(S.r2, S.gym, S.U2, at1, to1, { attendeesCount: 6 })), 'CAPACITY_FULL');
  assert.equal((await book(S.r2, S.gym, S.U2, at1, to1, { attendeesCount: 4 })).status, 201);                                  // 6 + 4 = aforo 10
  assert.equal(code(await api('POST', `/reservations/${a.body.data.id}/cancel`, { ...S.r1, body: { reason: 'Imprevisto' } })), 'CANCELLATION_DEADLINE'); // 30 h < 48 h
  assert.equal((await api('POST', `/reservations/${a.body.data.id}/cancel`, { ...S.a, body: { reason: 'Autorizado por administración' } })).body.data.status, 'cancelled');
});

test('horario semanal: día cerrado y mora que bloquea reservas', async () => {
  const c = await api('POST', '/common-areas', { ...S.a, body: { code: 'cancha', name: 'Cancha múltiple', areaType: 'sports_court', requiresApproval: false, minAdvanceHours: 1 } });
  S.cancha = c.body.data.id;
  await api('PUT', `/common-areas/${S.cancha}/schedules`, { ...S.a, body: { schedules: [1, 2, 3, 4, 5].map((d) => ({ dayOfWeek: d, openTime: '08:00', closeTime: '20:00' })) } });
  const sunday = [0, 1, 2, 3, 4, 5, 6].map(D).find((d) => dowOf(d) === 7), weekdays = [0, 1, 2, 3, 4, 5, 6, 7].map(D).filter((d) => dowOf(d) <= 5);
  assert.equal(code(await book(S.r1, S.cancha, S.U1, slot(sunday, '10:00', '11:00'), {})), 'OUTSIDE_SCHEDULE');
  assert.equal((await api('GET', `/common-areas/${S.cancha}/availability?date=${sunday}`, S.r1)).body.data.open, null);
  S.cd = weekdays;
  const ok = await book(S.r1, S.cancha, S.U1, slot(weekdays[0], '10:00', '11:00'), {});
  assert.equal(ok.status, 201); assert.equal(ok.body.data.status, 'approved'); S.cRes = ok.body.data.id;

  // vivienda 2 con cartera vencida
  const inv = await api('POST', '/invoices', { ...S.a, body: { unitId: S.U2, issueDate: '2026-01-01', dueDate: '2026-01-10', items: [{ description: 'Admin enero', unitPrice: 50000 }] } });
  await api('POST', `/invoices/${inv.body.data.id}/issue`, S.a);
  assert.equal(code(await book(S.r2, S.cancha, S.U2, slot(weekdays[1], '10:00', '11:00'), {})), 'UNIT_IN_ARREARS');
  assert.equal((await book(S.a, S.cancha, S.U2, slot(weekdays[1], '10:00', '11:00'), { requestedByPersonId: S.P2 })).status, 422); // el personal tampoco salta la regla
});

test('job: completa, marca no-show según política y cancela pendientes vencidas', async () => {
  const past = (id) => adminExec(`UPDATE reservations SET starts_at = now() - interval '5 hours', ends_at = now() - interval '3 hours' WHERE id = :id`, { id });
  const job = require('../src/jobs/closeReservations.job');
  await past(S.cRes); await job.run();
  assert.equal((await q(`SELECT status FROM reservations WHERE id = :id`, { id: S.cRes }))[0].status, 'completed');         // política por defecto: no exige check-in

  await adminExec(`INSERT INTO complex_policies (complex_id, policy_key, value) VALUES (:c, 'reservations.require_check_in', 'true'::jsonb)
                   ON CONFLICT (complex_id, policy_key) DO UPDATE SET value = 'true'::jsonb`, { c: S.cx });
  const b = await book(S.r1, S.cancha, S.U1, slot(S.cd[2], '10:00', '11:00'), {});
  await past(b.body.data.id); await job.run();
  assert.equal((await q(`SELECT status FROM reservations WHERE id = :id`, { id: b.body.data.id }))[0].status, 'no_show');   // exige check-in y nadie llegó

  const p = await book(S.r1, S.salon, S.U1, slot(D(11), '10:00', '12:00'), {});
  assert.equal(p.body.data.status, 'pending');
  await adminExec(`UPDATE reservations SET starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' WHERE id = :id`, { id: p.body.data.id });
  await job.run();
  const [pr] = await q(`SELECT status, cancellation_reason FROM reservations WHERE id = :id`, { id: p.body.data.id });
  assert.deepEqual([pr.status, pr.cancellation_reason], ['cancelled', 'Vencida sin aprobación']);
});

test('alcance y aislamiento: el residente ve lo suyo; otro conjunto no ve nada', async () => {
  const mine = await api('GET', '/reservations?limit=100', S.r2);
  assert.ok(mine.body.data.length > 0 && mine.body.data.every((r) => r.unit.code === 'R-102'));
  assert.equal((await api('GET', `/reservations/${S.res1}`, S.r2)).status, 404);
  assert.equal((await api('GET', `/reservations/${S.res1}`, S.r1)).status, 200);
  assert.equal((await api('GET', '/reservations', { token: S.other.token, complex: S.cx })).body.error.code, 'NO_MEMBERSHIP');
  assert.equal((await api('GET', '/reservations', S.other)).body.meta.total, 0);
  assert.equal((await api('GET', `/common-areas/${S.salon}`, S.other)).status, 404);
  assert.equal((await api('GET', `/common-areas/${S.salon}/availability?date=${D(5)}`, S.other)).status, 404);
});
