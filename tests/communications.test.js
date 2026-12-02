'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
process.env.NODE_ENV = 'test';
const app = require('../src/app');
const { adminExec, adminQuery, sequelize, adminSequelize } = require('../src/config/database');
const { client, mkUser } = require('./helpers');
const dispatcher = require('../src/integrations/messaging/dispatcher');
const { addDays } = require('../src/core/tz');

const sfx = crypto.randomBytes(3).toString('hex');
let server, api, login; const S = {};
const q = (sql, r) => adminQuery(sql, r);
const code = (res) => res.body.error && res.body.error.code;
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
const sent = [], failFor = new Set();

before(async () => {
  dispatcher.setAdapters({
    email: async (m) => { if (failFor.has(m.to)) throw new Error('smtp down'); sent.push({ ch: 'email', to: m.to, title: m.title }); return { messageId: `e${sent.length}` }; },
    whatsapp: async (m) => { sent.push({ ch: 'whatsapp', to: m.to, title: m.title }); return { messageId: `w${sent.length}` }; },
    push: async (m) => { sent.push({ ch: 'push', to: m.tokens, title: m.title }); return { messageId: `p${sent.length}` }; },
    sms: async (m) => { sent.push({ ch: 'sms', to: m.to }); return { messageId: 's' }; },
  });
  server = app.listen(0); ({ api, login } = client(`http://127.0.0.1:${server.address().port}`));
  const [plan] = await q(`SELECT id FROM plans WHERE code = 'professional'`);
  const mkCo = async (n) => {
    const [co] = await adminExec(`INSERT INTO management_companies (slug, legal_name, tax_id) VALUES (:s, :n, :t) RETURNING id`, { s: `m${n}-${sfx}`, n: `Empresa M${n}`, t: `30${n}1${sfx}` });
    await adminExec(`INSERT INTO subscriptions (company_id, plan_id, status) VALUES (:c, :p, 'active')`, { c: co.id, p: plan.id });
    const id = (await adminExec(`INSERT INTO complexes (company_id, slug, name, status) VALUES (:c, :s, :n, 'active') RETURNING id`, { c: co.id, s: `cm${n}-${sfx}`, n: `Conjunto M${n}` }))[0].id;
    return { id, co: co.id };
  };
  const c1 = await mkCo(1), c2 = await mkCo(2); S.cx = c1.id; S.co = c1.co; S.cx2 = c2.id;
  const em = (n) => `m.${n}.${sfx}@test.co`;
  S.mail = { P1: `p1.${sfx}@test.co`, P2: `p2.${sfx}@test.co` }; S.wa = '+573001112233';
  const person = async (n, extra = {}) => (await adminExec(`INSERT INTO persons (complex_id, document_number, first_name, email, whatsapp) VALUES (:c, :d, :n, :e, :w) RETURNING id`,
    { c: S.cx, d: `${n}${sfx}`, n, e: extra.email || null, w: extra.wa || null }))[0].id;
  S.P1 = await person('Rosa', { email: S.mail.P1, wa: S.wa }); S.P2 = await person('Sofía', { email: S.mail.P2 }); S.P3 = await person('Carla'); S.P4 = await person('Dario', { email: `p4.${sfx}@test.co` });
  await mkUser(em('admin'), 'complex_admin', S.cx);
  S.u1 = await mkUser(em('r1'), 'resident', S.cx, null, S.P1); S.u2 = await mkUser(em('r2'), 'resident', S.cx, null, S.P2); await mkUser(em('r3'), 'resident', S.cx, null, S.P3);
  await mkUser(em('other'), 'complex_admin', S.cx2);
  for (const [u, p] of [[S.u1, S.P1], [S.u2, S.P2]]) await adminExec(`UPDATE persons SET user_id = :u WHERE id = :p`, { u, p });
  S.a = { token: await login(em('admin')), complex: S.cx }; S.r1 = { token: await login(em('r1')), complex: S.cx }; S.r2 = { token: await login(em('r2')), complex: S.cx };
  S.r3 = { token: await login(em('r3')), complex: S.cx }; S.other = { token: await login(em('other')), complex: S.cx2 };
  S.T1 = (await api('POST', '/buildings', { ...S.a, body: { code: 'T1', name: 'Torre 1', buildingType: 'tower' } })).body.data.id;
  S.T2 = (await api('POST', '/buildings', { ...S.a, body: { code: 'T2', name: 'Torre 2', buildingType: 'tower' } })).body.data.id;
  const unit = async (code, b) => (await api('POST', '/units', { ...S.a, body: { code, coefficient: 1, buildingId: b } })).body.data.id;
  S.U1 = await unit('M-101', S.T1); S.U2 = await unit('M-102', S.T1); S.U3 = await unit('M-201', S.T2);
  const occ = (u, p, notif = true) => adminExec(`INSERT INTO unit_occupancies (complex_id, unit_id, person_id, resident_type, receives_notifications) VALUES (:c, :u, :p, 'owner', :n)`, { c: S.cx, u, p, n: notif });
  await occ(S.U1, S.P1); await occ(S.U2, S.P2); await occ(S.U1, S.P4, false);                  // P4 vive en M-101 pero no recibe notificaciones
  await adminExec(`INSERT INTO unit_ownerships (complex_id, unit_id, person_id) VALUES (:c, :u, :p)`, { c: S.cx, u: S.U3, p: S.P3 }); // P3 propietaria en la Torre 2
});
after(async () => { server.close(); await sequelize.close(); await adminSequelize.close(); });

const draft = (b) => api('POST', '/announcements', { ...S.a, body: { title: 'Aviso', body: 'Cuerpo del aviso', ...b } });
const custom = (personId, extra = {}) => draft({ audienceType: 'custom', targets: [{ targetType: 'custom', personId }], sendPush: false, sendWhatsapp: false, sendEmail: true, ...extra });
const publish = async (id) => (await api('POST', `/announcements/${id}/publish`, { ...S.a, body: {} })).body.data;

test('comunicado en borrador: validaciones, audiencia y que el residente no lo ve', async () => {
  assert.equal((await draft({ audienceType: 'building' })).status, 400);                                       // sin destinatarios
  assert.equal((await draft({ audienceType: 'building', targets: [{ targetType: 'unit', unitId: S.U1 }] })).status, 400); // tipo distinto
  const c = await draft({ title: 'Corte de agua', body: 'Mañana de 8 a 12 no habrá agua en la Torre 1', announcementType: 'maintenance', priority: 'high',
    audienceType: 'building', targets: [{ targetType: 'building', buildingId: S.T1 }], requiresReadConfirmation: true, sendEmail: true, sendWhatsapp: true });
  assert.equal(c.status, 201); assert.equal(c.body.data.status, 'draft'); assert.equal(c.body.data.announcementTargets.length, 1); S.ann = c.body.data.id;
  assert.equal((await api('POST', '/announcements', { ...S.r1, body: { title: 'Intento', body: 'x' } })).status, 403);
  assert.equal((await api('GET', '/announcements', S.r1)).body.meta.total, 0);
  assert.equal((await api('GET', `/announcements/${S.ann}`, S.r1)).status, 404);
  const au = (await api('GET', `/announcements/${S.ann}/audience`, S.a)).body.data;                           // Torre 1: P1 y P2 (P4 no recibe notificaciones)
  assert.deepEqual([au.total, au.withEmail, au.withWhatsapp], [2, 2, 1]);
  assert.equal((await api('GET', `/announcements/${S.ann}/audience`, S.r1)).status, 403);
  const all = await draft({ audienceType: 'all' });
  assert.equal((await api('GET', `/announcements/${all.body.data.id}/audience`, S.a)).body.data.total, 3);
});

test('publicar: reparte por canal según contacto, no se repite y queda inmutable', async () => {
  const p = (await api('POST', `/announcements/${S.ann}/publish`, { ...S.a, body: {} })).body.data;
  assert.equal(p.recipients, 2); assert.equal(p.announcement.status, 'published'); assert.ok(p.announcement.publishedAt);
  assert.deepEqual(p.delivery.created, { in_app: 2, email: 2, whatsapp: 1 });                                  // P2 no tiene WhatsApp
  assert.deepEqual([p.delivery.skipped.whatsapp, p.delivery.skipped.push], [1, 2]);                            // sin dispositivos push
  assert.equal(code(await api('POST', `/announcements/${S.ann}/publish`, { ...S.a, body: {} })), 'NOT_PUBLISHABLE');
  assert.equal(code(await api('PATCH', `/announcements/${S.ann}`, { ...S.a, body: { title: 'Nuevo título' } })), 'NOT_EDITABLE');
  assert.equal(code(await api('DELETE', `/announcements/${S.ann}`, S.a)), 'ALREADY_PUBLISHED');
});

test('bandeja del residente, lectura, confirmación y que nadie vea lo ajeno', async () => {
  assert.equal((await api('GET', '/announcements', S.r1)).body.meta.total, 1);
  assert.equal((await api('GET', '/announcements', S.r2)).body.meta.total, 1);
  assert.equal((await api('GET', '/announcements', S.r3)).body.meta.total, 0);                                 // Torre 2: no es destinataria
  assert.equal((await api('GET', `/announcements/${S.ann}`, S.r3)).status, 404);
  assert.equal((await api('POST', `/announcements/${S.ann}/read`, S.r3)).status, 404);
  assert.equal((await api('GET', `/announcements/${S.ann}`, S.r1)).body.data.myStatus.readAt, null);
  // regresión de seguridad: ningún filtro de la query puede ampliar la visibilidad
  assert.equal((await api('GET', '/announcements?unread=false', S.r3)).body.meta.total, 0);
  assert.equal((await api('GET', '/announcements?search=agua&unread=false', S.r3)).body.meta.total, 0);

  assert.equal((await api('POST', `/announcements/${S.ann}/read`, S.r1)).status, 200);
  assert.equal((await api('POST', `/announcements/${S.ann}/confirm`, S.r1)).status, 200);
  assert.equal((await api('GET', '/announcements?unread=true', S.r2)).body.meta.total, 1);
  assert.equal((await api('GET', '/announcements?unread=true', S.r1)).body.meta.total, 0);
  assert.equal((await api('GET', '/announcements?unread=false', S.r1)).body.meta.total, 1);
  assert.equal((await api('GET', '/announcements?unread=false', S.r2)).body.meta.total, 0);

  const rc = (await api('GET', `/announcements/${S.ann}/recipients`, S.a)).body.data;
  assert.deepEqual([rc.stats.total, rc.stats.read, rc.stats.confirmed, rc.stats.pending], [2, 1, 1, 1]);
  assert.equal((await api('GET', `/announcements/${S.ann}/recipients`, S.r1)).status, 403);
  const plain = await draft({ audienceType: 'unit', targets: [{ targetType: 'unit', unitId: S.U3 }], sendPush: false });
  await publish(plain.body.data.id);
  assert.equal(code(await api('POST', `/announcements/${plain.body.data.id}/confirm`, S.r3)), 'NO_CONFIRMATION');
});

test('recordatorio: solo a quienes no han confirmado y una vez por día', async () => {
  const r1 = (await api('POST', `/announcements/${S.ann}/remind`, { ...S.a, body: {} })).body.data;
  assert.equal(r1.pending, 1); assert.deepEqual([r1.delivery.created.in_app, r1.delivery.created.email], [1, 1]);   // solo P2
  const r2 = (await api('POST', `/announcements/${S.ann}/remind`, { ...S.a, body: {} })).body.data;
  assert.equal(r2.delivery.created.in_app || 0, 0);                                                              // mismo día: no se repite
});

test('preferencias y emergencias: el usuario silencia canales, la emergencia los ignora', async () => {
  assert.equal((await api('PUT', '/notifications/preferences', { ...S.r2, body: { preferences: [{ notificationType: 'announcement', channel: 'email', isEnabled: true, quietHoursStart: '25:00' }] } })).status, 400);
  await api('PUT', '/notifications/preferences', { ...S.r2, body: { preferences: [{ notificationType: 'announcement', channel: 'email', isEnabled: false }] } });
  assert.equal((await api('GET', '/notifications/preferences', S.r2)).body.data.length, 1);
  const g = await draft({ title: 'Reunión de convivencia', audienceType: 'all', sendEmail: true, sendPush: false });
  const p = await publish(g.body.data.id);
  assert.equal(p.recipients, 3); assert.equal(p.delivery.created.email, 1);                                       // P1 sí; P2 silenció; P3 sin correo
  const e = await draft({ title: 'EMERGENCIA: fuga de gas', announcementType: 'emergency', priority: 'emergency', audienceType: 'all', sendEmail: true, sendWhatsapp: true, sendPush: false });
  const pe = await publish(e.body.data.id);
  assert.equal(pe.delivery.created.email, 2);                                                                      // P1 y P2: la emergencia ignora la preferencia
  assert.equal(pe.delivery.created.whatsapp, 1);
});

test('dispositivos push: registro, reasignación del token y entrega solo a quien tiene dispositivo', async () => {
  S.token = `fcm-${sfx}-token-abcdef123`;
  const dev = (who) => api('POST', '/notifications/devices', { ...who, body: { platform: 'android', deviceToken: S.token, deviceName: 'Pixel' } });
  assert.equal((await dev(S.r1)).status, 201); assert.equal((await dev(S.r2)).status, 201); assert.equal((await dev(S.r1)).status, 201);
  const [d] = await q(`SELECT user_id, count(*) OVER () AS n FROM push_devices WHERE device_token = :t`, { t: S.token });
  assert.deepEqual([d.user_id, Number(d.n)], [S.u1, 1]);                                                           // un token, un dueño
  const g = await draft({ title: 'Mantenimiento ascensor', audienceType: 'all', sendEmail: false, sendPush: true });
  const p = await publish(g.body.data.id);
  assert.deepEqual([p.delivery.created.push, p.delivery.skipped.push], [1, 2]);
  assert.equal((await api('DELETE', `/notifications/devices/${S.token}`, S.r2)).status, 404);                     // no es suyo
});

test('despachador: entrega por canal, reintentos con espera, fallo definitivo y horas de silencio', async () => {
  const r = await dispatcher.processPending({ complexId: S.cx });
  assert.equal(r.sent + r.cancelled, r.claimed); assert.ok(r.sent >= 5);
  assert.equal(r.cancelled, 2);                                                                                    // los 2 correos de P2 creados antes de que silenciara el canal
  const has = (ch, to, title) => sent.some((m) => m.ch === ch && (Array.isArray(m.to) ? m.to.includes(to) : m.to === to) && (!title || m.title.includes(title)));
  assert.ok(has('email', S.mail.P1, 'Corte de agua')); assert.ok(has('whatsapp', S.wa, 'Corte de agua'));
  assert.ok(!has('email', S.mail.P2, 'Corte de agua'));                                                             // P2 silenció el correo antes de la entrega: se respeta su última decisión
  assert.equal(Number((await q(`SELECT count(*) AS n FROM notifications WHERE complex_id = :c AND status = 'cancelled' AND channel = 'email'`, { c: S.cx }))[0].n), 2);
  assert.ok(has('push', S.token, 'Mantenimiento ascensor'));
  assert.ok(!has('email', S.mail.P2, 'Reunión de convivencia'));                                                    // silenciado por el usuario
  assert.equal(Number((await q(`SELECT count(*) AS n FROM notifications WHERE complex_id = :c AND channel <> 'in_app' AND status = 'pending'`, { c: S.cx }))[0].n), 0);
  assert.ok((await q(`SELECT provider_message_id FROM notifications WHERE complex_id = :c AND status = 'sent' LIMIT 1`, { c: S.cx }))[0].provider_message_id);

  await api('PUT', '/notifications/preferences', { ...S.r2, body: { preferences: [{ notificationType: 'announcement', channel: 'email', isEnabled: true }] } });
  // reintento: falla, queda pendiente con espera; luego se entrega
  const a1 = (await custom(S.P2, { title: 'Aviso con reintento' })).body.data.id; await publish(a1);
  failFor.add(S.mail.P2);
  assert.equal((await dispatcher.processPending({ complexId: S.cx })).retried, 1);
  const [n1] = await q(`SELECT status, attempts, error_message, scheduled_at > now() AS later FROM notifications WHERE entity_id = :a AND channel = 'email'`, { a: a1 });
  assert.deepEqual([n1.status, n1.attempts, n1.error_message, n1.later], ['pending', 1, 'smtp down', true]);
  assert.equal((await dispatcher.processPending({ complexId: S.cx })).claimed, 0);                                  // aún no toca reintentar
  failFor.clear(); await adminExec(`UPDATE notifications SET scheduled_at = now() WHERE entity_id = :a`, { a: a1 });
  assert.equal((await dispatcher.processPending({ complexId: S.cx })).sent, 1);
  assert.equal((await q(`SELECT status FROM notifications WHERE entity_id = :a AND channel = 'email'`, { a: a1 }))[0].status, 'sent');

  // agota los intentos
  const a2 = (await custom(S.P2, { title: 'Aviso que siempre falla' })).body.data.id; await publish(a2);
  await adminExec(`UPDATE notifications SET attempts = 4 WHERE entity_id = :a AND channel = 'email'`, { a: a2 });
  failFor.add(S.mail.P2);
  assert.equal((await dispatcher.processPending({ complexId: S.cx })).failed, 1);
  const [n2] = await q(`SELECT status, attempts, failed_at IS NOT NULL AS has_failed FROM notifications WHERE entity_id = :a AND channel = 'email'`, { a: a2 });
  assert.deepEqual([n2.status, n2.attempts, n2.has_failed], ['failed', 5, true]); failFor.clear();

  // horas de silencio: se pospone (sin gastar intento) salvo emergencias
  await api('PUT', '/notifications/preferences', { ...S.r2, body: { preferences: [
    { notificationType: 'announcement', channel: 'email', isEnabled: true, quietHoursStart: '00:00', quietHoursEnd: '23:59' },
    { notificationType: 'emergency', channel: 'email', isEnabled: true, quietHoursStart: '00:00', quietHoursEnd: '23:59' }] } });
  const a3 = (await custom(S.P2, { title: 'Aviso en horas de silencio' })).body.data.id; await publish(a3);
  const a4 = (await custom(S.P2, { title: 'EMERGENCIA en silencio', announcementType: 'emergency', priority: 'emergency' })).body.data.id; await publish(a4);
  const before = sent.length;
  const r3 = await dispatcher.processPending({ complexId: S.cx });
  assert.deepEqual([r3.postponed, r3.sent], [1, 1]);
  const [n3] = await q(`SELECT status, attempts, scheduled_at > now() AS later FROM notifications WHERE entity_id = :a AND channel = 'email'`, { a: a3 });
  assert.deepEqual([n3.status, n3.attempts, n3.later], ['pending', 0, true]);
  assert.ok(sent.slice(before).some((m) => m.title.includes('EMERGENCIA en silencio')) && !sent.slice(before).some((m) => m.title.includes('horas de silencio')));
});

test('bandeja de notificaciones: no leídas, marcar leída y aislamiento entre usuarios', async () => {
  const l = await api('GET', '/notifications/me?limit=100', S.r1);
  assert.ok(l.body.data.some((n) => n.title === 'Corte de agua') && l.body.data.every((n) => n.channel === 'in_app'));
  const unread = (await api('GET', '/notifications/me/unread-count', S.r1)).body.data.unread;
  assert.ok(unread > 0);
  const first = l.body.data.find((n) => !n.readAt);
  assert.equal((await api('POST', `/notifications/${first.id}/read`, S.r2)).status, 404);                          // no es de R2
  assert.equal((await api('POST', `/notifications/${first.id}/read`, S.r1)).body.data.status, 'read');
  assert.equal((await api('GET', '/notifications/me/unread-count', S.r1)).body.data.unread, unread - 1);
  assert.ok((await api('POST', '/notifications/me/read-all', S.r1)).body.data.updated >= 0);
  assert.equal((await api('GET', '/notifications/me/unread-count', S.r1)).body.data.unread, 0);
  assert.ok((await api('GET', '/notifications/me?type=announcement', S.r1)).body.data.every((n) => n.notificationType === 'announcement'));
});

test('plantillas y recordatorios de pago: vencimientos próximos sin duplicar', async () => {
  assert.equal((await api('GET', '/notification-templates', S.r1)).status, 403);
  const t = await api('POST', '/notification-templates', { ...S.a, body: { code: 'payment_reminder', channel: 'in_app', subject: 'Factura {{invoiceNumber}} por vencer', body: 'Hola, tu factura {{invoiceNumber}} por ${{amount}} vence el {{dueDate}}' } });
  assert.equal(t.status, 201);
  const pv = await api('POST', '/notification-templates/preview', { ...S.a, body: { subject: 'Hola {{name}}', body: 'Total {{amount}}', variables: { name: 'Rosa', amount: '10.000' } } });
  assert.deepEqual([pv.body.data.subject, pv.body.data.body], ['Hola Rosa', 'Total 10.000']);

  const due = addDays(today, 5);                                                                                   // billing_settings: avisar 5 y 1 día antes
  const inv = await api('POST', '/invoices', { ...S.a, body: { unitId: S.U1, billedPersonId: S.P1, issueDate: today, dueDate: due, items: [{ description: 'Administración', unitPrice: 150000 }] } });
  await api('POST', `/invoices/${inv.body.data.id}/issue`, S.a);
  const job = require('../src/jobs/paymentReminders.job'), c = { id: S.cx, company_id: S.co, timezone: 'America/Bogota' };
  const r1 = await job.runForComplex(c, { today });
  assert.deepEqual([r1.invoices, r1.notifications], [1, 2]);                                                       // in_app + email para P1
  const [n] = await q(`SELECT title, body FROM notifications WHERE entity_id = :i AND channel = 'in_app'`, { i: inv.body.data.id });
  assert.match(n.title, /^Factura FA-\d{6} por vencer$/); assert.ok(n.body.includes('150.000') && n.body.includes(due));
  assert.equal((await job.runForComplex(c, { today })).notifications, 0);                                          // idempotente
  assert.equal((await job.runForComplex(c, { today: addDays(today, 4) })).invoices, 1);                           // a 1 día: segundo recordatorio
});

test('programación y vigencia: lo programado lo publica el job; lo vencido desaparece', async () => {
  const s = await draft({ title: 'Asamblea general', audienceType: 'all', scheduledFor: new Date(Date.now() + 86400e3).toISOString(), sendPush: false });
  const id = s.body.data.id;
  const pr = (await api('POST', `/announcements/${id}/publish`, { ...S.a, body: {} })).body.data;
  assert.equal(pr.scheduled, true); assert.equal(pr.announcement.status, 'scheduled');
  assert.equal((await api('GET', `/announcements/${id}/recipients`, S.a)).body.data.stats.total, 0);
  assert.equal((await api('PATCH', `/announcements/${id}`, { ...S.a, body: { title: 'Asamblea general ordinaria' } })).status, 200);   // editable mientras está programado
  await adminExec(`UPDATE announcements SET scheduled_for = now() - interval '1 minute' WHERE id = :id`, { id });
  await require('../src/jobs/publishAnnouncements.job').run();
  const pub = (await api('GET', `/announcements/${id}`, S.a)).body.data;
  assert.equal(pub.status, 'published'); assert.equal((await api('GET', `/announcements/${id}/recipients`, S.a)).body.data.stats.total, 3);
  assert.ok((await api('GET', '/announcements?limit=100', S.r1)).body.data.some((a) => a.id === id));
  await adminExec(`UPDATE announcements SET expires_at = now() - interval '1 minute' WHERE id = :id`, { id });
  assert.ok(!(await api('GET', '/announcements?limit=100', S.r1)).body.data.some((a) => a.id === id));            // vencido: sale de la bandeja
  const old = await draft({ title: 'Ya venció', audienceType: 'all', expiresAt: new Date(Date.now() - 3600e3).toISOString() });
  assert.equal((await api('POST', `/announcements/${old.body.data.id}/publish`, { ...S.a, body: {} })).status, 422);
});

test('aislamiento: otro conjunto no ve comunicados, notificaciones ni plantillas de este', async () => {
  assert.equal((await api('GET', '/announcements', { token: S.other.token, complex: S.cx })).body.error.code, 'NO_MEMBERSHIP');
  assert.equal((await api('GET', '/announcements', S.other)).body.meta.total, 0);
  assert.equal((await api('GET', `/announcements/${S.ann}`, S.other)).status, 404);
  assert.equal((await api('GET', '/notifications/me', S.other)).body.meta.total, 0);
  assert.ok(!(await api('GET', '/notification-templates', S.other)).body.data.some((t) => t.code === 'payment_reminder'));
});
