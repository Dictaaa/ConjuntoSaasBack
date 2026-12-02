'use strict';
/**
 * Verificación rápida de que la API corre bien contra tu base de datos.
 * Primero:  npm run dev   (en otra terminal)    Luego:  npm run smoke
 * Usa el conjunto de demostración (npm run seed:demo). Variables opcionales: SMOKE_URL, DEMO_PASSWORD.
 */
require('dotenv').config();
const BASE = process.env.SMOKE_URL || `http://localhost:${process.env.PORT || 3000}`;
const PASS = process.env.DEMO_PASSWORD || 'Demo12345678';
const S = {};
const results = [];

async function call(method, path, { token, complex, body } = {}) {
  const res = await fetch(`${BASE}${path.startsWith('/health') ? '' : '/api/v1'}${path}`, { method, signal: AbortSignal.timeout(20000),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(complex ? { 'x-complex-id': complex } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* no JSON */ }
  return { status: res.status, body: json };
}
async function check(name, fn) {
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t0 }); console.log(`  ✓ ${name}  (${Date.now() - t0} ms)`); }
  catch (e) { results.push({ name, ok: false }); console.log(`  ✗ ${name}\n      ${e.message}`); }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

(async () => {
  console.log(`\nProbando ${BASE}\n`);
  await check('El servidor responde y llega a la base de datos (/health)', async () => { const r = await call('GET', '/health'); expect(r.status === 200, `HTTP ${r.status}: ¿está corriendo npm run dev?`); });
  await check('Rechaza una contraseña incorrecta', async () => { const r = await call('POST', '/auth/login', { body: { email: 'admin@demo.co', password: 'Incorrecta123' } }); expect(r.status === 401, `esperaba 401 y fue ${r.status}`); });
  await check('Inicia sesión como administrador', async () => {
    const r = await call('POST', '/auth/login', { body: { email: 'admin@demo.co', password: PASS } });
    expect(r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.body && r.body.error)} — ¿ejecutaste npm run seed:demo?`);
    S.token = r.body.data.accessToken; S.complex = r.body.data.memberships[0].complex.id; expect(S.complex, 'el usuario no tiene conjunto');
  });
  const a = () => ({ token: S.token, complex: S.complex });
  await check('Devuelve el perfil (/auth/me)', async () => { const r = await call('GET', '/auth/me', { token: S.token }); expect(r.body.data.user.email === 'admin@demo.co', 'perfil inesperado'); });
  await check('Exige sesión (sin token → 401)', async () => expect((await call('GET', '/units', { complex: S.complex })).status === 401, 'debía responder 401'));
  await check('Exige conjunto (sin X-Complex-Id → 400)', async () => expect((await call('GET', '/units', { token: S.token })).status === 400, 'debía responder 400'));
  await check('Aísla conjuntos (conjunto ajeno → 403/404)', async () => { const r = await call('GET', '/units', { token: S.token, complex: '00000000-0000-4000-8000-000000000000' }); expect([403, 404].includes(r.status), `fue ${r.status}`); });
  await check('Lista las 10 viviendas del demo', async () => { const r = await call('GET', '/units?limit=50', a()); expect(r.status === 200 && r.body.meta.total >= 10, `HTTP ${r.status}, total ${r.body && r.body.meta && r.body.meta.total}`); });
  await check('Conceptos de cobro cargados (ADM)', async () => { const r = await call('GET', '/fee-concepts', a()); expect(r.body.data.some((c) => c.code === 'ADM'), 'falta el concepto ADM: el trigger de datos iniciales no corrió'); });
  await check('Vista previa de la cuota: 10 viviendas × 10 % = 10.000.000', async () => {
    const s = await call('GET', '/fee-schedules', a()); const r = await call('GET', `/fee-schedules/${s.body.data[0].id}/preview`, a());
    expect(r.body.data.totals.monthlyBilled === '10000000.00', `facturaría ${r.body.data.totals.monthlyBilled}`); });
  await check('Preautoriza una visita y genera su QR', async () => {
    const u = (await call('GET', '/units?search=D-101', a())).body.data[0];
    const r = await call('POST', '/visits', { ...a(), body: { unitId: u.id, visitor: { documentNumber: `SMOKE${Date.now()}`, fullName: 'Visitante de prueba' } } });
    expect(r.status === 201 && r.body.data.qrToken, `HTTP ${r.status} ${JSON.stringify(r.body && r.body.error)}`); S.visit = r.body.data.id; });
  await check('Cancela esa visita (limpieza)', async () => expect((await call('POST', `/visits/${S.visit}/cancel`, { ...a(), body: {} })).status === 200, 'no se pudo cancelar'));
  await check('Categorías de PQRS y de mantenimiento cargadas', async () => {
    const p = await call('GET', '/pqrs/categories', a()), m = await call('GET', '/maintenance-categories?limit=50', a());
    expect(p.body.data.length >= 7 && m.body.data.length >= 12, `PQRS ${p.body.data.length}, mantenimiento ${m.body.data.length}`); });
  await check('Crea y elimina un comunicado en borrador', async () => {
    const c = await call('POST', '/announcements', { ...a(), body: { title: 'Prueba de humo', body: 'Se puede borrar', audienceType: 'all' } });
    expect(c.status === 201, `HTTP ${c.status}`); expect((await call('DELETE', `/announcements/${c.body.data.id}`, a())).status === 204, 'no se pudo eliminar'); });
  await check('Bandeja de notificaciones responde', async () => expect((await call('GET', '/notifications/me/unread-count', a())).status === 200, 'falló'));
  await check('Un propietario NO puede crear viviendas (permisos por rol)', async () => {
    const l = await call('POST', '/auth/login', { body: { email: 'propietario@demo.co', password: PASS } }); const t = { token: l.body.data.accessToken, complex: S.complex };
    const r = await call('POST', '/units', { ...t, body: { code: 'HACK-1' } }); expect(r.status === 403, `fue ${r.status}`);
    const inv = await call('GET', '/invoices', t); expect(inv.status === 200, `facturas propias: HTTP ${inv.status}`); });

  const bad = results.filter((r) => !r.ok);
  console.log(`\n${bad.length ? '✗' : '✓'} ${results.length - bad.length}/${results.length} comprobaciones correctas${bad.length ? `\n\nFallaron:\n${bad.map((b) => '  - ' + b.name).join('\n')}` : '\n\nTodo funciona. Ya puedes usar la API.'}\n`);
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
