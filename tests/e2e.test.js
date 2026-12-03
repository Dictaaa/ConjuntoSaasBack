'use strict';
/**
 * Prueba de integración contra una BD real (usa .env). Verifica auth, RBAC, RLS multi-tenant y reglas de negocio.
 *   npm test
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { authenticator } = require('otplib');
const crypto = require('crypto');

process.env.NODE_ENV = 'test';
const app = require('../src/app');
const { adminExec, adminQuery, sequelize, adminSequelize } = require('../src/config/database');

const sfx = crypto.randomBytes(3).toString('hex');
const PASS = 'Password123';
let server, base;
const S = {}; // estado compartido

async function api(method, path, { token, complex, body, headers = {} } = {}) {
  const res = await fetch(base + '/api/v1' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(complex ? { 'x-complex-id': complex } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const login = (email, password = PASS, extra = {}) => api('POST', '/auth/login', { body: { email, password, ...extra } });

async function mkUser(email, roleCode, complexId, companyId) {
  const hash = await bcrypt.hash(PASS, 4);
  const [u] = await adminExec(`INSERT INTO users (email, password_hash, first_name, status) VALUES (:email, :hash, 'Test', 'active') RETURNING id`, { email, hash });
  const [role] = await adminQuery(`SELECT id FROM roles WHERE code = :roleCode AND is_system`, { roleCode });
  await adminExec(`INSERT INTO memberships (user_id, role_id, complex_id, company_id) VALUES (:uid, :rid, :complexId, :companyId)`,
    { uid: u.id, rid: role.id, complexId, companyId: complexId ? null : companyId });
  return u.id;
}

before(async () => {
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
  const [plan] = await adminQuery(`SELECT id FROM plans WHERE code = 'professional'`);
  const [co1] = await adminExec(`INSERT INTO management_companies (slug, legal_name, tax_id) VALUES (:s, 'Empresa 1', :t) RETURNING id`, { s: `e1-${sfx}`, t: `9001${sfx}` });
  const [co2] = await adminExec(`INSERT INTO management_companies (slug, legal_name, tax_id) VALUES (:s, 'Empresa 2', :t) RETURNING id`, { s: `e2-${sfx}`, t: `9002${sfx}` });
  S.co1 = co1.id;
  for (const c of [co1, co2]) await adminExec(`INSERT INTO subscriptions (company_id, plan_id, status) VALUES (:c, :p, 'active')`, { c: c.id, p: plan.id });
  const [c1] = await adminExec(`INSERT INTO complexes (company_id, slug, name, status) VALUES (:c, :s, 'Torres del Mar', 'active') RETURNING id`, { c: co1.id, s: `tm-${sfx}` });
  const [c2] = await adminExec(`INSERT INTO complexes (company_id, slug, name, status) VALUES (:c, :s, 'Mirador', 'active') RETURNING id`, { c: co2.id, s: `mi-${sfx}` });
  S.c1 = c1.id; S.c2 = c2.id;
  S.adminA = `admin.a.${sfx}@test.co`; S.adminB = `admin.b.${sfx}@test.co`; S.resident = `res.${sfx}@test.co`;
  await mkUser(S.adminA, 'complex_admin', S.c1, co1.id);
  await mkUser(S.adminB, 'complex_admin', S.c2, co2.id);
  await mkUser(S.resident, 'resident', S.c1, co1.id);
});
after(async () => { server.close(); await sequelize.close(); await adminSequelize.close(); });

test('health', async () => { assert.equal((await fetch(base + '/health')).status, 200); });

test('login: credenciales inválidas, correctas y /me', async () => {
  assert.equal((await login(S.adminA, 'incorrecta')).status, 401);
  const r = await login(S.adminA);
  assert.equal(r.status, 200);
  assert.ok(r.body.data.accessToken && r.body.data.refreshToken);
  assert.equal(r.body.data.memberships[0].roleCode, 'complex_admin');
  assert.equal(r.body.data.memberships[0].complex.id, S.c1);
  S.tokA = r.body.data;
  const me = await api('GET', '/auth/me', { token: S.tokA.accessToken });
  assert.equal(me.body.data.user.email, S.adminA);
  assert.equal((await api('GET', '/auth/me')).status, 401);
});

test('refresh: rota el token, tolera la repetición inmediata y detecta la reutilización', async () => {
  const old = S.tokA.refreshToken;
  const r1 = await api('POST', '/auth/refresh', { body: { refreshToken: old } });
  assert.equal(r1.status, 200);
  // Dos pestañas o un reintento de red: el mismo token otra vez en segundos no es robo (no cierra las sesiones)
  const again = await api('POST', '/auth/refresh', { body: { refreshToken: old } });
  assert.equal(again.status, 401); assert.equal(again.body.error.code, 'REFRESH_TOKEN_ROTATED');
  // Pasado el margen, reutilizar el token viejo = robo probable: se revocan todas las sesiones
  const hash = crypto.createHash('sha256').update(old).digest('hex');
  await adminExec(`UPDATE user_sessions SET revoked_at = now() - interval '1 hour' WHERE refresh_token_hash = :hash`, { hash });
  const reuse = await api('POST', '/auth/refresh', { body: { refreshToken: old } });
  assert.equal(reuse.status, 401); assert.equal(reuse.body.error.code, 'REFRESH_TOKEN_REUSED');
  const after = await api('POST', '/auth/refresh', { body: { refreshToken: r1.body.data.refreshToken } });
  assert.equal(after.status, 401); // la sesión nueva también quedó revocada
  S.tokA = (await login(S.adminA)).body.data; // sesión nueva
});

test('tenant: header obligatorio y sin membresía = 403', async () => {
  assert.equal((await api('GET', '/units', { token: S.tokA.accessToken })).status, 400);
  const r = await api('GET', '/units', { token: S.tokA.accessToken, complex: S.c2 });
  assert.equal(r.status, 403); assert.equal(r.body.error.code, 'NO_MEMBERSHIP');
});

test('units: CRUD, validación, duplicados y soft delete', async () => {
  const ok = { token: S.tokA.accessToken, complex: S.c1 };
  const bad = await api('POST', '/units', { ...ok, body: { code: 'A-502', coefficient: 150 } });
  assert.equal(bad.status, 400);
  const mal = await api('POST', '/units', { ...ok, body: { code: 'A-502', complexId: S.c2 } }); // campo no permitido (strict)
  assert.equal(mal.status, 400);

  const c = await api('POST', '/units', { ...ok, body: { code: 'A-502', coefficient: 1.5, kind: 'apartment', bedrooms: 3 } });
  assert.equal(c.status, 201); assert.equal(c.body.data.complexId, S.c1); assert.ok(c.body.data.createdBy);
  S.unit = c.body.data.id;
  assert.equal((await api('POST', '/units', { ...ok, body: { code: 'A-502' } })).status, 409);

  const l = await api('GET', '/units?search=A-5&sort=code:asc', ok);
  assert.equal(l.body.meta.total, 1);
  const u = await api('PATCH', `/units/${S.unit}`, { ...ok, body: { occupancyStatus: 'rented', coefficient: 1.75 } });
  assert.equal(u.body.data.occupancyStatus, 'rented');
  assert.equal(Number(u.body.data.coefficient), 1.75);
});

test('RLS: un conjunto no ve ni toca datos de otro', async () => {
  S.tokB = (await login(S.adminB)).body.data;
  const okB = { token: S.tokB.accessToken, complex: S.c2 };
  const cb = await api('POST', '/units', { ...okB, body: { code: 'A-502', coefficient: 2 } }); // mismo código, otro conjunto: permitido
  assert.equal(cb.status, 201);
  assert.equal((await api('GET', '/units', okB)).body.meta.total, 1);
  assert.equal((await api('GET', `/units/${S.unit}`, okB)).status, 404);
  assert.equal((await api('PATCH', `/units/${S.unit}`, { ...okB, body: { notes: 'hack' } })).status, 404);
  assert.equal((await api('DELETE', `/units/${S.unit}`, okB)).status, 404);
  // Aunque la API fallara, la BD lo impide: insertar con otro complex_id dentro de la transacción de c1 viola RLS
  const { runInTenant } = require('../src/core/transaction');
  await assert.rejects(runInTenant({ userId: null, complexId: S.c1 }, () => sequelize.query(
    `INSERT INTO units (complex_id, code) VALUES ('${S.c2}', 'HACK')`)), /row-level security/);
});

test('RBAC: el residente no puede gestionar viviendas', async () => {
  const t = (await login(S.resident)).body.data.accessToken;
  const r = await api('POST', '/units', { token: t, complex: S.c1, body: { code: 'X-1' } });
  assert.equal(r.status, 403); assert.equal(r.body.error.code, 'PERMISSION_DENIED');
  assert.equal((await api('GET', '/units', { token: t, complex: S.c1 })).status, 403);
});

test('traspaso de propiedad: cierra el propietario anterior y respeta el 100%', async () => {
  const ok = { token: S.tokA.accessToken, complex: S.c1 };
  const mkPerson = async (n) => (await adminExec(`INSERT INTO persons (complex_id, document_number, first_name) VALUES (:c, :d, :n) RETURNING id`, { c: S.c1, d: `${n}${sfx}`, n }))[0].id;
  const p1 = await mkPerson('Ana'), p2 = await mkPerson('Beto'), p3 = await mkPerson('Carla');
  const t1 = await api('POST', `/units/${S.unit}/ownerships/transfer`, { ...ok, body: { personId: p1 } });
  assert.equal(t1.status, 201); assert.equal(t1.body.data.isPrimary, true);
  const t2 = await api('POST', `/units/${S.unit}/ownerships/transfer`, { ...ok, body: { personId: p2, ownershipPercentage: 50, replaceCurrent: false } });
  assert.equal(t2.status, 422); // 100% + 50% > 100%
  const t3 = await api('POST', `/units/${S.unit}/ownerships/transfer`, { ...ok, body: { personId: p3 } });
  assert.equal(t3.status, 201);
  const d = await api('GET', `/units/${S.unit}`, ok);
  assert.equal(d.body.data.owners.length, 1); assert.equal(d.body.data.owners[0].person.firstName ?? d.body.data.owners[0].person.fullName, d.body.data.owners[0].person.fullName);
  assert.match(d.body.data.owners[0].person.fullName, /Carla/);
  assert.equal(d.body.data.building, null);
  const h = await api('GET', `/units/${S.unit}/ownerships`, ok);
  assert.equal(h.body.data.length, 2); // Ana (cerrada) + Carla
});

test('auditoría de BD: created_by y audit_logs se llenan con el usuario de la petición', async () => {
  const [row] = await adminQuery(`SELECT created_by, updated_by FROM units WHERE id = :id`, { id: S.unit });
  assert.ok(row.created_by);
  const logs = await adminQuery(`SELECT action, user_id, changed_fields FROM audit_logs WHERE table_name = 'units' AND record_id = :id ORDER BY created_at`, { id: S.unit });
  assert.ok(logs.length >= 2); assert.ok(logs.every((l) => l.user_id));
  assert.ok(logs.some((l) => l.action === 'UPDATE' && l.changed_fields.includes('coefficient')));
});

test('MFA: configurar, exigir código y bloquear sin él', async () => {
  const t = S.tokA.accessToken;
  const setup = await api('POST', '/auth/mfa/setup', { token: t });
  assert.ok(setup.body.data.otpauthUrl.startsWith('otpauth://'));
  assert.equal((await api('POST', '/auth/mfa/enable', { token: t, body: { code: '000000' } })).status, 400);
  assert.equal((await api('POST', '/auth/mfa/enable', { token: t, body: { code: authenticator.generate(setup.body.data.secret) } })).status, 204);
  const noCode = await login(S.adminA);
  assert.equal(noCode.status, 401); assert.equal(noCode.body.error.code, 'MFA_REQUIRED');
  const withCode = await login(S.adminA, PASS, { mfaCode: authenticator.generate(setup.body.data.secret) });
  assert.equal(withCode.status, 200);
  const [u] = await adminQuery(`SELECT mfa_secret FROM users WHERE email = :e`, { e: S.adminA });
  assert.ok(!u.mfa_secret.includes(setup.body.data.secret)); // se guarda cifrado
});

test('cambio de contraseña revoca las demás sesiones', async () => {
  const a = (await login(S.resident)).body.data, b = (await login(S.resident)).body.data;
  const r = await api('POST', '/auth/change-password', { token: a.accessToken, body: { currentPassword: PASS, newPassword: 'NuevaClave456' } });
  assert.equal(r.status, 204);
  await new Promise((res) => setTimeout(res, 16_000 * 0 + 50));
  assert.equal((await api('POST', '/auth/refresh', { body: { refreshToken: b.refreshToken } })).status, 401);
  assert.equal((await login(S.resident, 'NuevaClave456')).status, 200);
});

test('bloqueo de cuenta tras 5 intentos fallidos', async () => {
  const email = `lock.${sfx}@test.co`; await mkUser(email, 'resident', S.c1, S.co1);
  for (let i = 0; i < 5; i++) assert.equal((await login(email, 'mala')).status, 401);
  const r = await login(email, PASS);
  assert.equal(r.status, 423);
});

test('suscripción suspendida: lectura permitida, escritura 402', async () => {
  await adminExec(`UPDATE subscriptions SET status = 'suspended' WHERE company_id = :c`, { c: S.co1 });
  require('../src/middlewares/tenant').clearComplexCache();
  const ok = { token: S.tokA.accessToken, complex: S.c1 };
  assert.equal((await api('GET', '/units', ok)).status, 200);
  const w = await api('POST', '/units', { ...ok, body: { code: 'Z-9' } });
  assert.equal(w.status, 402); assert.equal(w.body.error.code, 'SUBSCRIPTION_INACTIVE');
  await adminExec(`UPDATE subscriptions SET status = 'active' WHERE company_id = :c`, { c: S.co1 });
  require('../src/middlewares/tenant').clearComplexCache();
});

test('DELETE es lógico (deleted_at) y luego 404', async () => {
  const ok = { token: S.tokA.accessToken, complex: S.c1 };
  assert.equal((await api('DELETE', `/units/${S.unit}`, ok)).status, 204);
  assert.equal((await api('GET', `/units/${S.unit}`, ok)).status, 404);
  const [row] = await adminQuery(`SELECT deleted_at FROM units WHERE id = :id`, { id: S.unit });
  assert.ok(row.deleted_at);
});
