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
const q = (sql, r) => adminQuery(sql, r);
const future = (h) => new Date(Date.now() + h * 3600_000).toISOString();
const person = async (cx, n) => (await adminExec(`INSERT INTO persons (complex_id, document_number, first_name) VALUES (:c, :d, :n) RETURNING id`, { c: cx, d: `${n}${sfx}`, n }))[0].id;

before(async () => {
  server = app.listen(0); ({ api, login } = client(`http://127.0.0.1:${server.address().port}`));
  const [plan] = await q(`SELECT id FROM plans WHERE code = 'professional'`);
  const mkCo = async (n) => {
    const [co] = await adminExec(`INSERT INTO management_companies (slug, legal_name, tax_id) VALUES (:s, :n, :t) RETURNING id`, { s: `g${n}-${sfx}`, n: `Empresa G${n}`, t: `60${n}1${sfx}` });
    await adminExec(`INSERT INTO subscriptions (company_id, plan_id, status) VALUES (:c, :p, 'active')`, { c: co.id, p: plan.id });
    const [cx] = await adminExec(`INSERT INTO complexes (company_id, slug, name, status) VALUES (:c, :s, :n, 'active') RETURNING id`, { c: co.id, s: `cg${n}-${sfx}`, n: `Conjunto G${n}` });
    return cx.id;
  };
  S.cx = await mkCo(1); S.cx2 = await mkCo(2);
  const em = (n) => `g.${n}.${sfx}@test.co`;
  S.P1 = await person(S.cx, 'Rosa'); S.P2 = await person(S.cx, 'Sofía');
  await mkUser(em('admin'), 'complex_admin', S.cx); await mkUser(em('guard'), 'security_guard', S.cx);
  await mkUser(em('r1'), 'resident', S.cx, null, S.P1); await mkUser(em('r2'), 'resident', S.cx, null, S.P2);
  await mkUser(em('other'), 'complex_admin', S.cx2);
  S.tAdmin = await login(em('admin')); S.tGuard = await login(em('guard')); S.tR1 = await login(em('r1')); S.tR2 = await login(em('r2')); S.tOther = await login(em('other'));
  S.a = { token: S.tAdmin, complex: S.cx }; S.g = { token: S.tGuard, complex: S.cx }; S.r1 = { token: S.tR1, complex: S.cx }; S.r2 = { token: S.tR2, complex: S.cx };
  S.U1 = (await api('POST', '/units', { ...S.a, body: { code: 'G-101', coefficient: 1 } })).body.data.id;
  S.U2 = (await api('POST', '/units', { ...S.a, body: { code: 'G-102', coefficient: 1 } })).body.data.id;
  for (const [u, p] of [[S.U1, S.P1], [S.U2, S.P2]]) await adminExec(`INSERT INTO unit_occupancies (complex_id, unit_id, person_id, resident_type) VALUES (:c, :u, :p, 'owner')`, { c: S.cx, u, p });
});
after(async () => { server.close(); await sequelize.close(); await adminSequelize.close(); });

test('puntos de acceso: el personal lee, solo administración borra, el residente no ve', async () => {
  const c = await api('POST', '/access-points', { ...S.a, body: { code: 'port1', name: 'Portería principal', accessPointType: 'main_gate' } });
  assert.equal(c.status, 201); assert.equal(c.body.data.code, 'PORT1'); S.ap = c.body.data.id;
  assert.equal((await api('GET', '/access-points', S.g)).status, 200);
  assert.equal((await api('DELETE', `/access-points/${S.ap}`, S.g)).status, 403);
  assert.equal((await api('GET', '/access-points', S.r1)).status, 403);
});

test('residente preautoriza: QR, visitante reutilizado, alcance por vivienda, notificación', async () => {
  const body = { unitId: S.U1, visitor: { documentNumber: '111222', fullName: 'Juan Pérez', phone: '3001112233' }, vehiclePlate: 'abc123', companions: [{ fullName: 'Ana Pérez' }], purpose: 'Visita familiar' };
  const c = await api('POST', '/visits', { ...S.r1, body });
  assert.equal(c.status, 201);
  const v = c.body.data; S.v1 = v.id; S.qr1 = v.qrToken;
  assert.equal(v.status, 'preauthorized'); assert.equal(v.vehiclePlate, 'ABC123'); assert.equal(v.qrToken.length, 32);
  assert.equal(v.authorizedByPersonId, S.P1); assert.equal(v.companionsCount, 1); assert.equal(v.visitCompanions.length, 1);
  assert.ok(new Date(v.validUntil) > new Date());
  const again = await api('POST', '/visits', { ...S.r1, body: { unitId: S.U1, visitor: { documentNumber: '111222', fullName: 'Juan P.' } } });
  assert.equal(again.body.data.visitorId, v.visitorId);                                   // mismo visitante, no duplica
  assert.equal((await q(`SELECT 1 FROM visitors WHERE complex_id = :c AND document_number = '111222'`, { c: S.cx })).length, 1);
  assert.ok((await q(`SELECT 1 FROM notifications WHERE entity_id = :v AND person_id = :p`, { v: v.id, p: S.P1 })).length >= 1);

  assert.equal((await api('POST', '/visits', { ...S.r1, body: { ...body, unitId: S.U2 } })).body.error.code, 'NOT_YOUR_UNIT');
  assert.equal((await api('POST', '/visits', { ...S.r1, body: { ...body, validFrom: future(-5), validUntil: future(-1) } })).status, 422);
  assert.equal((await api('GET', '/visits', S.r1)).body.meta.total, 2);
  assert.equal((await api('GET', '/visits', S.r2)).body.meta.total, 0);
  assert.equal((await api('GET', `/visits/${S.v1}`, S.r2)).status, 404);
  assert.equal((await api('GET', '/visitors', S.r1)).status, 403);                        // directorio solo para personal
  assert.equal((await api('GET', '/visits?search=Juan', S.g)).body.meta.total, 2);        // búsqueda por nombre del visitante
});

test('ingreso por QR y salida: eventos, contador y quién puede operar', async () => {
  assert.equal((await api('POST', `/visits/${S.v1}/check-in`, { ...S.r1, body: {} })).status, 403);   // el residente no opera la puerta
  const ci = await api('POST', '/visits/check-in-by-qr', { ...S.g, body: { qrToken: S.qr1, accessPointId: S.ap } });
  assert.equal(ci.status, 200); assert.equal(ci.body.data.status, 'checked_in'); assert.ok(ci.body.data.checkedInAt);
  assert.equal((await api('POST', `/visits/${S.v1}/check-in`, { ...S.g, body: {} })).body.error.code, 'ALREADY_CHECKED_IN');
  assert.equal((await api('POST', '/visits/check-in-by-qr', { ...S.g, body: { qrToken: 'x'.repeat(32) } })).status, 404);
  assert.equal((await api('GET', '/visits/on-site', S.g)).body.data.length, 1);
  const [vis] = await q(`SELECT visit_count FROM visitors WHERE complex_id = :c AND document_number = '111222'`, { c: S.cx });
  assert.equal(vis.visit_count, 1);
  assert.ok((await q(`SELECT 1 FROM notifications WHERE entity_id = :v AND title = 'Tu visitante llegó'`, { v: S.v1 })).length >= 1);

  const co = await api('POST', `/visits/${S.v1}/check-out`, { ...S.g, body: { accessPointId: S.ap } });
  assert.equal(co.body.data.status, 'checked_out');
  assert.equal((await api('POST', `/visits/${S.v1}/check-out`, { ...S.g, body: {} })).status, 409);
  assert.equal((await api('GET', '/visits/on-site', S.g)).body.data.length, 0);

  const ev = await api('GET', `/access-events?visitorId=${ci.body.data.visitorId}&from=2020-01-01&to=2099-12-31`, S.g);
  assert.deepEqual(ev.body.data.map((e) => [e.direction, e.result, e.method]), [['out', 'granted', 'manual'], ['in', 'granted', 'qr']]);
  assert.equal((await api('GET', '/access-events', S.r1)).status, 403);
});

test('autorización vencida: se rechaza, se alerta y queda en el historial', async () => {
  const c = await api('POST', '/visits', { ...S.r1, body: { unitId: S.U1, visitor: { documentNumber: '333444', fullName: 'Luis Vencido' } } });
  await adminExec(`UPDATE visits SET valid_from = now() - interval '2 hours', valid_until = now() - interval '1 hour', qr_expires_at = now() - interval '1 hour' WHERE id = :id`, { id: c.body.data.id });
  const r = await api('POST', `/visits/${c.body.data.id}/check-in`, { ...S.g, body: { accessPointId: S.ap } });
  assert.equal(r.status, 409); assert.equal(r.body.error.code, 'VISIT_EXPIRED');
  const [v] = await q(`SELECT status FROM visits WHERE id = :id`, { id: c.body.data.id });
  assert.equal(v.status, 'expired');                                                       // el commit conservó el cambio de estado
  assert.equal((await q(`SELECT 1 FROM access_alerts WHERE visit_id = :id AND alert_type = 'expired_authorization' AND status = 'open'`, { id: c.body.data.id })).length, 1);
  assert.equal((await q(`SELECT 1 FROM access_events WHERE visit_id = :id AND result = 'denied'`, { id: c.body.data.id })).length, 1);
});

test('lista negra: bloqueo, no preautorizar, ingreso denegado con alerta, desbloqueo', async () => {
  const c = await api('POST', '/visits', { ...S.r1, body: { unitId: S.U1, visitor: { documentNumber: '999000', fullName: 'Pedro Vetado' } } });
  const vid = c.body.data.visitorId;
  assert.equal((await api('POST', `/visitors/${vid}/block`, { ...S.r1, body: { reason: 'Hurto reportado' } })).status, 403);   // residente no bloquea
  const b = await api('POST', `/visitors/${vid}/block`, { ...S.a, body: { reason: 'Hurto reportado en torre B' } });
  assert.equal(b.body.data.isBlocked, true);
  assert.equal((await api('POST', `/visitors/${vid}/block`, { ...S.a, body: { reason: 'Otra vez' } })).status, 409);

  const r = await api('POST', `/visits/${c.body.data.id}/check-in`, { ...S.g, body: { accessPointId: S.ap } });
  assert.equal(r.status, 403); assert.equal(r.body.error.code, 'VISITOR_BLOCKED'); assert.ok(r.body.data.alertId);
  const [al] = await q(`SELECT alert_type, severity, status FROM access_alerts WHERE id = :id`, { id: r.body.data.alertId });
  assert.deepEqual([al.alert_type, al.severity, al.status], ['blacklisted_visitor', 'high', 'open']);
  assert.equal((await q(`SELECT status FROM visits WHERE id = :id`, { id: c.body.data.id }))[0].status, 'denied');

  const again = await api('POST', '/visits', { ...S.r1, body: { unitId: S.U1, visitor: { documentNumber: '999000', fullName: 'Pedro Vetado' } } });
  assert.equal(again.status, 422); assert.equal(again.body.error.code, 'VISITOR_BLOCKED');
  await api('POST', `/visitors/${vid}/unblock`, { ...S.a });
  assert.equal((await api('POST', '/visits', { ...S.r1, body: { unitId: S.U1, visitor: { documentNumber: '999000', fullName: 'Pedro Vetado' } } })).status, 201);
  S.blockedVisitor = vid;
});

test('ingreso sin preautorización (portería): exige quién autoriza y respeta la política del conjunto', async () => {
  const body = { unitId: S.U1, visitor: { documentNumber: '555000', fullName: 'Domiciliario Rappi' }, visitType: 'delivery', authorizationMethod: 'intercom', checkIn: true, accessPointId: S.ap };
  assert.equal((await api('POST', '/visits', { ...S.g, body })).status, 422);                                      // falta authorizedByPersonId
  assert.equal((await api('POST', '/visits', { ...S.g, body: { ...body, authorizedByPersonId: S.P2 } })).status, 422); // P2 no vive en U1
  const ok = await api('POST', '/visits', { ...S.g, body: { ...body, authorizedByPersonId: S.P1 } });
  assert.equal(ok.status, 201); assert.equal(ok.body.data.status, 'checked_in'); assert.equal(ok.body.data.authorizationMethod, 'intercom');

  await adminExec(`UPDATE complex_policies SET value = 'true'::jsonb WHERE complex_id = :c AND policy_key = 'visitors.require_preauthorization'`, { c: S.cx });
  assert.equal((await api('POST', '/visits', { ...S.g, body: { ...body, authorizedByPersonId: S.P1, visitor: { documentNumber: '555001', fullName: 'Otro' } } })).status, 422);
  await adminExec(`UPDATE complex_policies SET value = 'false'::jsonb WHERE complex_id = :c AND policy_key = 'visitors.require_preauthorization'`, { c: S.cx });

  // un vetado que llega directo a la puerta: denegado + alerta (aunque no haya preautorización)
  await api('POST', `/visitors/${S.blockedVisitor}/block`, { ...S.a, body: { reason: 'Reincidente' } });
  const bad = await api('POST', '/visits', { ...S.g, body: { ...body, authorizedByPersonId: S.P1, visitor: { documentNumber: '999000', fullName: 'Pedro Vetado' } } });
  assert.equal(bad.status, 403); assert.equal(bad.body.error.code, 'VISITOR_BLOCKED');
  assert.equal((await q(`SELECT status FROM visits WHERE id = :id`, { id: bad.body.data.visitId }))[0].status, 'denied');
});

test('rechazar, cancelar y modificar visitas pendientes', async () => {
  const mk = async (n) => (await api('POST', '/visits', { ...S.r1, body: { unitId: S.U1, visitor: { documentNumber: n, fullName: `V ${n}` } } })).body.data.id;
  const a = await mk('700001'), b = await mk('700002');
  assert.equal((await api('POST', `/visits/${a}/deny`, { ...S.g, body: { reason: 'El residente no responde' } })).body.data.status, 'denied');
  assert.equal((await api('POST', `/visits/${a}/deny`, { ...S.g, body: { reason: 'Otra vez' } })).status, 409);
  assert.equal((await api('POST', `/visits/${b}/cancel`, { ...S.r2, body: {} })).status, 404);                    // otra vivienda
  const up = await api('PATCH', `/visits/${b}`, { ...S.r1, body: { vehiclePlate: 'xyz987', companions: [{ fullName: 'A' + 'a' }, { fullName: 'Bb' }] } });
  assert.equal(up.body.data.vehiclePlate, 'XYZ987'); assert.equal(up.body.data.companionsCount, 2);
  assert.equal((await api('POST', `/visits/${b}/cancel`, S.r1)).body.data.status, 'cancelled');
  assert.equal((await api('POST', `/visits/${b}/cancel`, S.r1)).status, 409);
  assert.equal((await api('PATCH', `/visits/${b}`, { ...S.r1, body: { purpose: 'x' } })).status, 409);
});

test('alertas: listar, atender, resolver y botón de pánico manual', async () => {
  const l = await api('GET', '/access-alerts?status=open', S.g);
  assert.ok(l.body.meta.total >= 3); const id = l.body.data[0].id;
  assert.equal((await api('POST', `/access-alerts/${id}/acknowledge`, S.g)).body.data.status, 'acknowledged');
  assert.equal((await api('POST', `/access-alerts/${id}/acknowledge`, S.g)).status, 409);
  const res = await api('POST', `/access-alerts/${id}/resolve`, { ...S.g, body: { notes: 'Se informó a la administración' } });
  assert.equal(res.body.data.status, 'resolved'); assert.ok(res.body.data.resolvedAt);
  const p = await api('POST', '/access-alerts', { ...S.g, body: { alertType: 'panic_button', severity: 'critical', message: 'Disturbio en portería', accessPointId: S.ap } });
  assert.equal(p.status, 201);
  assert.equal((await api('GET', '/access-alerts', S.r1)).status, 403);
});

test('job: las visitas pendientes vencidas pasan a expired', async () => {
  const c = await api('POST', '/visits', { ...S.r1, body: { unitId: S.U1, visitor: { documentNumber: '800001', fullName: 'Pendiente' } } });
  await adminExec(`UPDATE visits SET valid_from = now() - interval '3 hours', valid_until = now() - interval '2 hours' WHERE id = :id`, { id: c.body.data.id });
  await require('../src/jobs/expireVisits.job').run();
  assert.equal((await q(`SELECT status FROM visits WHERE id = :id`, { id: c.body.data.id }))[0].status, 'expired');
});

test('aislamiento: otro conjunto no ve ni accede a la portería de este', async () => {
  const other = { token: S.tOther, complex: S.cx };
  assert.equal((await api('GET', '/visits', other)).body.error.code, 'NO_MEMBERSHIP');
  const own = await api('GET', '/visits', { token: S.tOther, complex: S.cx2 });
  assert.equal(own.status, 200); assert.equal(own.body.meta.total, 0);
  assert.equal((await api('GET', `/visits/${S.v1}`, { token: S.tOther, complex: S.cx2 })).status, 404);
  assert.equal((await api('GET', '/access-events', { token: S.tOther, complex: S.cx2 })).body.meta.total, 0);
});
