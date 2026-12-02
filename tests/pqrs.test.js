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
const code = (res) => res.body.error && res.body.error.code;
const person = async (cx, n) => (await adminExec(`INSERT INTO persons (complex_id, document_number, first_name) VALUES (:c, :d, :n) RETURNING id`, { c: cx, d: `${n}${sfx}`, n }))[0].id;
const ticket = (who, body = {}) => api('POST', '/pqrs', { ...who, body: { requestType: 'petition', subject: 'Solicitud de prueba', description: 'Descripción de la solicitud', ...body } });

before(async () => {
  server = app.listen(0); ({ api, login } = client(`http://127.0.0.1:${server.address().port}`));
  const [plan] = await q(`SELECT id FROM plans WHERE code = 'professional'`);
  const mkCo = async (n) => {
    const [co] = await adminExec(`INSERT INTO management_companies (slug, legal_name, tax_id) VALUES (:s, :n, :t) RETURNING id`, { s: `q${n}-${sfx}`, n: `Empresa Q${n}`, t: `40${n}1${sfx}` });
    await adminExec(`INSERT INTO subscriptions (company_id, plan_id, status) VALUES (:c, :p, 'active')`, { c: co.id, p: plan.id });
    return (await adminExec(`INSERT INTO complexes (company_id, slug, name, status) VALUES (:c, :s, :n, 'active') RETURNING id`, { c: co.id, s: `cq${n}-${sfx}`, n: `Conjunto Q${n}` }))[0].id;
  };
  S.cx = await mkCo(1); S.cx2 = await mkCo(2);
  const em = (n) => `q.${n}.${sfx}@test.co`;
  S.P1 = await person(S.cx, 'Rosa'); S.P2 = await person(S.cx, 'Sofía');
  S.adminId = await mkUser(em('admin'), 'complex_admin', S.cx); await mkUser(em('r1'), 'resident', S.cx, null, S.P1); await mkUser(em('r2'), 'resident', S.cx, null, S.P2);
  await mkUser(em('recep'), 'receptionist', S.cx); S.foreignUser = await mkUser(em('other'), 'complex_admin', S.cx2);
  S.a = { token: await login(em('admin')), complex: S.cx }; S.r1 = { token: await login(em('r1')), complex: S.cx }; S.r2 = { token: await login(em('r2')), complex: S.cx };
  S.rec = { token: await login(em('recep')), complex: S.cx };
  S.U1 = (await api('POST', '/units', { ...S.a, body: { code: 'Q-101', coefficient: 1 } })).body.data.id;
  S.U2 = (await api('POST', '/units', { ...S.a, body: { code: 'Q-102', coefficient: 1 } })).body.data.id;
  for (const [u, p] of [[S.U1, S.P1], [S.U2, S.P2]]) await adminExec(`INSERT INTO unit_occupancies (complex_id, unit_id, person_id, resident_type) VALUES (:c, :u, :p, 'owner')`, { c: S.cx, u, p });
});
after(async () => { server.close(); await sequelize.close(); await adminSequelize.close(); });

test('categorías: catálogo visible, solo el personal gestiona, responsable por defecto debe ser del conjunto', async () => {
  const l = await api('GET', '/pqrs/categories', S.r1);
  assert.equal(l.status, 200); const seg = l.body.data.find((c) => c.code === 'SEGUR');
  assert.equal(seg.defaultSlaHours, 24); S.seg = seg.id;
  assert.equal((await api('POST', '/pqrs/categories', { ...S.r1, body: { code: 'x', name: 'x' } })).status, 403);
  assert.equal((await api('POST', '/pqrs/categories', { ...S.a, body: { code: 'urgente', name: 'Urgencias', defaultSlaHours: 4, defaultAssigneeUserId: S.foreignUser } })).status, 422);
  const c = await api('POST', '/pqrs/categories', { ...S.a, body: { code: 'urgente', name: 'Urgencias', defaultSlaHours: 4, defaultAssigneeUserId: S.adminId } });
  assert.equal(c.status, 201); assert.equal(c.body.data.code, 'URGENTE'); S.urg = c.body.data.id;
});

test('crear ticket: número, SLA por categoría, el residente no fija prioridad ni vivienda ajena', async () => {
  const c = await ticket(S.r1, { requestType: 'complaint', categoryId: S.seg, subject: 'Ruido excesivo', description: 'Música a alto volumen en la torre', priority: 'urgent', unitId: S.U1 });
  assert.equal(c.status, 201); const t = c.body.data; S.t1 = t.id;
  assert.match(t.ticketNumber, /^PQ-\d{6}$/);
  assert.deepEqual([t.status, t.priority, t.channel, t.requesterPersonId], ['new', 'medium', 'app', S.P1]);
  assert.ok(Math.abs(new Date(t.dueAt) - Date.now() - 24 * 3600e3) < 60e3);                 // categoría SEGUR: 24 h
  assert.equal(t.sla.state, 'on_track'); assert.equal(t.history.length, 1); assert.equal(t.history[0].from, null);
  assert.ok((await q(`SELECT 1 FROM notifications WHERE entity_id = :t AND person_id = :p AND title LIKE 'Recibimos tu solicitud%'`, { t: t.id, p: S.P1 })).length >= 1);
  assert.equal((await ticket(S.r1, { unitId: S.U2 })).body.error.code, 'NOT_YOUR_UNIT');
  assert.equal((await api('POST', '/pqrs', { ...S.r1, body: { requestType: 'petition', description: 'sin asunto' } })).status, 400);

  const auto = await ticket(S.r2, { categoryId: S.urg, subject: 'Fuga de agua' });                 // categoría con responsable por defecto
  assert.deepEqual([auto.body.data.status, auto.body.data.assignedToUserId], ['in_review', S.adminId]);
  assert.ok(Math.abs(new Date(auto.body.data.dueAt) - Date.now() - 4 * 3600e3) < 60e3); S.t2 = auto.body.data.id;
  assert.ok((await q(`SELECT 1 FROM notifications WHERE entity_id = :t AND user_id = :u AND title LIKE 'Nuevo ticket%'`, { t: S.t2, u: S.adminId })).length === 1);
});

test('visibilidad y filtros: cada residente ve lo suyo, el personal todo', async () => {
  assert.equal((await api('GET', '/pqrs', S.r2)).body.meta.total, 1);
  assert.equal((await api('GET', `/pqrs/${S.t1}`, S.r2)).status, 404);
  const all = await api('GET', '/pqrs', S.a); assert.equal(all.body.meta.total, 2);
  assert.equal((await api('GET', '/pqrs?status=new', S.a)).body.meta.total, 1);
  assert.equal((await api('GET', '/pqrs?search=Ruido', S.a)).body.meta.total, 1);
  assert.equal((await api('GET', '/pqrs?mine=true', S.a)).body.meta.total, 1);                    // asignados a mí
  assert.equal((await api('GET', `/pqrs?categoryId=${S.seg}`, S.a)).body.meta.total, 1);
  assert.ok(all.body.data[0].category && all.body.data[0].sla);
});

test('gestión: máquina de estados, asignación, comentarios internos y permisos', async () => {
  const st = (who, id, status, notes) => api('POST', `/pqrs/${id}/status`, { ...who, body: { status, notes } });
  assert.equal(code(await st(S.a, S.t1, 'closed')), 'INVALID_TRANSITION');                        // new → closed no existe
  assert.equal((await st(S.r1, S.t1, 'in_progress')).status, 403);
  assert.equal((await api('POST', `/pqrs/${S.t1}/assign`, { ...S.a, body: { userId: S.foreignUser } })).status, 422);
  const as = await api('POST', `/pqrs/${S.t1}/assign`, { ...S.a, body: { userId: S.adminId } });
  assert.deepEqual([as.body.data.status, as.body.data.assignedToUserId], ['in_review', S.adminId]);
  const ip = await st(S.a, S.t1, 'in_progress', 'Revisando con vigilancia');
  assert.equal(ip.body.data.history.at(-1).notes, 'Revisando con vigilancia');

  await api('POST', `/pqrs/${S.t1}/comments`, { ...S.a, body: { body: 'Nota interna: llamar al vigilante', isInternal: true } });
  await api('POST', `/pqrs/${S.t1}/comments`, { ...S.a, body: { body: 'Estamos revisando tu caso' } });
  await api('POST', `/pqrs/${S.t1}/comments`, { ...S.r1, body: { body: 'Gracias, sigue pasando de noche', isInternal: true } });   // el residente no puede escribir notas internas
  const rv = (await api('GET', `/pqrs/${S.t1}`, S.r1)).body.data, av = (await api('GET', `/pqrs/${S.t1}`, S.a)).body.data;
  assert.equal(rv.comments.length, 2); assert.ok(rv.comments.every((c) => !c.isInternal));
  assert.equal(av.comments.length, 3);
  assert.equal((await api('POST', `/pqrs/${S.t1}/comments`, { ...S.r2, body: { body: 'intruso' } })).status, 404);
  assert.equal((await api('POST', `/pqrs/${S.t1}/comments`, { ...S.rec, body: { body: 'recepción ajena' } })).status, 404);    // no es solicitante ni gestor
  assert.equal((await api('POST', `/pqrs/${S.t1}/responses`, { ...S.rec, body: { responseText: 'no debería' } })).status, 403);
});

test('respuestas: primera respuesta, respuesta final resuelve y cumple el SLA', async () => {
  const r1 = await api('POST', `/pqrs/${S.t1}/responses`, { ...S.a, body: { responseText: 'Hablamos con los vecinos del apartamento 502' } });
  assert.equal(r1.status, 201); assert.ok(r1.body.data.firstResponseAt); assert.equal(r1.body.data.status, 'in_progress');
  assert.ok((await q(`SELECT 1 FROM notifications WHERE entity_id = :t AND person_id = :p AND title LIKE 'Respuesta a tu solicitud%'`, { t: S.t1, p: S.P1 })).length >= 1);
  const fin = await api('POST', `/pqrs/${S.t1}/responses`, { ...S.a, body: { responseText: 'Se levantó un acta de convivencia; el ruido cesó.', isFinal: true } });
  const t = fin.body.data;
  assert.equal(t.status, 'resolved'); assert.ok(t.resolvedAt); assert.match(t.resolutionSummary, /acta de convivencia/); assert.equal(t.sla.state, 'met'); assert.equal(t.responses.length, 2);
});

test('cierre, calificación y reapertura con historial completo', async () => {
  assert.equal((await api('POST', `/pqrs/${S.t1}/close`, { ...S.r2, body: {} })).status, 404);
  const c = await api('POST', `/pqrs/${S.t1}/close`, { ...S.r1, body: { rating: 5, comment: 'Muy buena atención' } });
  assert.deepEqual([c.body.data.status, c.body.data.satisfactionRating], ['closed', 5]); assert.ok(c.body.data.closedAt);
  assert.equal((await api('POST', `/pqrs/${S.t1}/close`, { ...S.r1, body: {} })).status, 409);
  const ro = await api('POST', `/pqrs/${S.t1}/reopen`, { ...S.r1, body: { reason: 'El ruido volvió esta semana' } });
  assert.equal(ro.body.data.status, 'reopened'); assert.equal(ro.body.data.reopenedCount, 1); assert.equal(ro.body.data.closedAt, null);
  assert.equal(code(await api('POST', `/pqrs/${S.t1}/reopen`, { ...S.r1, body: { reason: 'otra vez seguido' } })), 'INVALID_TRANSITION');
  assert.deepEqual(ro.body.data.history.map((h) => h.to), ['new', 'in_review', 'in_progress', 'resolved', 'closed', 'reopened']);
  assert.equal(ro.body.data.history.at(-1).notes, 'El ruido volvió esta semana');

  // plazo de reapertura (15 días): el residente lo pierde, el personal no
  const t3 = (await ticket(S.r1, { subject: 'Cambio de medidor' })).body.data.id;
  await api('POST', `/pqrs/${t3}/responses`, { ...S.a, body: { responseText: 'Listo, medidor cambiado', isFinal: true } });
  await adminExec(`UPDATE pqrs_requests SET resolved_at = now() - interval '40 days' WHERE id = :id`, { id: t3 });
  assert.equal(code(await api('POST', `/pqrs/${t3}/reopen`, { ...S.r1, body: { reason: 'Quiero reabrirlo ahora' } })), 'REOPEN_WINDOW_EXPIRED');
  assert.equal((await api('POST', `/pqrs/${t3}/reopen`, { ...S.a, body: { reason: 'Reapertura administrativa' } })).body.data.status, 'reopened');
});

test('SLA vencido: filtro, escalamiento automático, cierre automático y estadísticas', async () => {
  const t4 = (await ticket(S.r1, { subject: 'Daño en ascensor' })).body.data.id;
  await adminExec(`UPDATE pqrs_requests SET due_at = now() - interval '1 hour' WHERE id = :id`, { id: t4 });
  const od = await api('GET', '/pqrs?overdue=true', S.a);
  assert.ok(od.body.data.some((x) => x.id === t4 && x.sla.state === 'overdue'));
  const t5 = (await ticket(S.r2, { subject: 'Resuelto hace días' })).body.data.id;
  await api('POST', `/pqrs/${t5}/responses`, { ...S.a, body: { responseText: 'Resuelto', isFinal: true } });
  await adminExec(`UPDATE pqrs_requests SET resolved_at = now() - interval '8 days' WHERE id = :id`, { id: t5 });

  await require('../src/jobs/pqrsMaintenance.job').run();
  const [e] = await q(`SELECT status FROM pqrs_requests WHERE id = :id`, { id: t4 });
  assert.equal(e.status, 'escalated');
  const h = await q(`SELECT from_status, to_status, changed_by FROM pqrs_status_history WHERE request_id = :id ORDER BY created_at`, { id: t4 });
  assert.deepEqual([h.at(-1).from_status, h.at(-1).to_status, h.at(-1).changed_by], ['new', 'escalated', null]);   // lo hizo el sistema
  assert.equal((await q(`SELECT status FROM pqrs_requests WHERE id = :id`, { id: t5 }))[0].status, 'closed');     // resuelto hace > 7 días

  const st = (await api('GET', '/pqrs/stats', S.a)).body.data;
  assert.ok(st.total >= 5 && Number.isInteger(st.open) && st.overdue >= 0);
  assert.ok(st.byStatus.some((x) => x.status === 'escalated')); assert.ok(st.byCategory.length >= 1);
  assert.equal(typeof st.avgFirstResponseHours, 'number'); assert.equal(typeof st.avgRating, 'number');
  assert.equal((await api('GET', '/pqrs/stats', S.r1)).status, 403);
});

test('anónimos y registro a nombre del residente', async () => {
  const an = await ticket(S.r1, { subject: 'Denuncia sensible', isAnonymous: true });
  assert.equal(an.body.data.requesterPersonId, null); assert.equal(an.body.data.isAnonymous, true);
  const view = (await api('GET', `/pqrs/${an.body.data.id}`, S.a)).body.data;
  assert.equal(view.createdBy, undefined);                                                       // el personal no ve quién fue
  assert.ok((await api('GET', '/pqrs?search=sensible', S.r1)).body.data.length === 1);          // el autor sí puede seguirlo
  assert.equal((await api('GET', '/pqrs?search=sensible', S.r2)).body.meta.total, 0);

  const on = await api('POST', '/pqrs', { ...S.a, body: { requestType: 'claim', subject: 'Reclamo por teléfono', description: 'El residente llamó a la oficina', requesterPersonId: S.P2, channel: 'phone', priority: 'high' } });
  assert.deepEqual([on.body.data.requesterPersonId, on.body.data.channel, on.body.data.priority], [S.P2, 'phone', 'high']);
  assert.ok((await api('GET', '/pqrs?search=teléfono', S.r2)).body.data.length === 1);
});

test('encuestas: borrador oculto, validación por tipo, una respuesta por usuario y resultados', async () => {
  const qs = [
    { questionText: '¿Cómo califica la atención?', questionType: 'rating' }, { questionText: '¿Volvería a contactarnos?', questionType: 'yes_no' },
    { questionText: '¿Qué tal el tiempo de respuesta?', questionType: 'single_choice', options: ['Excelente', 'Regular', 'Malo'] },
    { questionText: '¿Qué áreas mejorar?', questionType: 'multiple_choice', options: ['Aseo', 'Seguridad', 'Ruido'], isRequired: false },
    { questionText: 'Comentarios', questionType: 'text', isRequired: false },
  ];
  assert.equal((await api('POST', '/surveys', { ...S.a, body: { title: 'Mala', questions: [{ questionText: 'Elige', questionType: 'single_choice', options: ['solo una'] }] } })).status, 400);
  const c = await api('POST', '/surveys', { ...S.a, body: { title: 'Satisfacción de atención', surveyType: 'pqrs_satisfaction', questions: qs } });
  assert.equal(c.status, 201); const sv = c.body.data; S.sv = sv.id;
  assert.equal((await api('POST', '/surveys', { ...S.r1, body: { title: 'intento', questions: qs } })).status, 403);
  assert.equal((await api('GET', '/surveys', S.r1)).body.meta.total, 0);
  assert.equal((await api('GET', `/surveys/${S.sv}`, S.r1)).status, 404);                          // borrador oculto
  assert.equal((await api('POST', `/surveys/${S.sv}/publish`, S.a)).body.data.status, 'active');
  const ls = await api('GET', '/surveys', S.r1);
  assert.equal(ls.body.meta.total, 1); assert.equal(ls.body.data[0].answered, false);
  const det = (await api('GET', `/surveys/${S.sv}`, S.r1)).body.data;
  assert.equal(det.surveyQuestions.length, 5); const id = (txt) => det.surveyQuestions.find((x) => x.questionText.startsWith(txt)).id;
  const R = (r, o) => api('POST', `/surveys/${S.sv}/respond`, { ...r, body: { answers: o } });
  const good = (rate, yn, tm, extra = []) => [{ questionId: id('¿Cómo'), answerNumber: rate }, { questionId: id('¿Volvería'), answerText: yn }, { questionId: id('¿Qué tal'), answerOptions: [tm] }, ...extra];

  const bad = await R(S.r1, good(9, 'maybe', 'Pésimo'));
  assert.equal(bad.status, 422); assert.equal(bad.body.error.details.length, 3);                    // rating, yes_no y opción inválidos
  assert.equal((await R(S.r1, [{ questionId: id('¿Cómo'), answerNumber: 4 }])).status, 422);       // faltan obligatorias
  assert.equal((await R(S.r1, [...good(4, 'yes', 'Regular'), { questionId: crypto.randomUUID(), answerText: 'x' }])).status, 422);
  const ok1 = await R(S.r1, good(5, 'yes', 'Excelente', [{ questionId: id('¿Qué áreas'), answerOptions: ['Aseo', 'Ruido'] }, { questionId: id('Comentarios'), answerText: 'Todo bien' }]));
  assert.equal(ok1.status, 201);
  assert.equal(code(await R(S.r1, good(5, 'yes', 'Excelente'))), 'ALREADY_ANSWERED');
  assert.equal((await R(S.r2, good(3, 'no', 'Malo', [{ questionId: id('¿Qué áreas'), answerOptions: ['Aseo'] }]))).status, 201);
  assert.equal((await api('GET', '/surveys', S.r1)).body.data[0].answered, true);

  const res = (await api('GET', `/surveys/${S.sv}/results`, S.a)).body.data;
  assert.equal(res.responses, 2);
  const rq = (t) => res.questions.find((x) => x.questionText.startsWith(t));
  assert.equal(rq('¿Cómo').average, 4); assert.deepEqual(rq('¿Cómo').distribution, { 1: 0, 2: 0, 3: 1, 4: 0, 5: 1 });
  assert.deepEqual(rq('¿Volvería').counts, { yes: 1, no: 1 }); assert.deepEqual(rq('¿Qué tal').counts, { Excelente: 1, Regular: 0, Malo: 1 });
  assert.deepEqual(rq('¿Qué áreas').counts, { Aseo: 2, Seguridad: 0, Ruido: 1 }); assert.deepEqual(rq('Comentarios').texts, ['Todo bien']);
  assert.equal((await api('GET', `/surveys/${S.sv}/results`, S.r1)).status, 403);
  assert.equal(code(await api('PUT', `/surveys/${S.sv}/questions`, { ...S.a, body: { questions: qs } })), 'HAS_RESPONSES');
  assert.equal((await api('DELETE', `/surveys/${S.sv}`, S.a)).status, 409);
  assert.equal((await api('POST', `/surveys/${S.sv}/close`, S.a)).body.data.status, 'closed');
  assert.equal(code(await R(S.a, good(5, 'yes', 'Excelente'))), 'SURVEY_NOT_OPEN');
});

test('encuesta anónima, ligada a un ticket y con ventana de fechas', async () => {
  const mk = async (b) => { const c = await api('POST', '/surveys', { ...S.a, body: { questions: [{ questionText: '¿Cómo califica?', questionType: 'rating' }], ...b } }); await api('POST', `/surveys/${c.body.data.id}/publish`, S.a); return c.body.data; };
  const anon = await mk({ title: 'Clima de convivencia', isAnonymous: true });
  const qid = (await api('GET', `/surveys/${anon.id}`, S.r1)).body.data.surveyQuestions[0].id;
  const r = await api('POST', `/surveys/${anon.id}/respond`, { ...S.r1, body: { answers: [{ questionId: qid, answerNumber: 4 }] } });
  assert.equal((await q(`SELECT respondent_person_id FROM survey_responses WHERE id = :id`, { id: r.body.data.responseId }))[0].respondent_person_id, null);   // no se guarda quién respondió
  assert.equal(code(await api('POST', `/surveys/${anon.id}/respond`, { ...S.r1, body: { answers: [{ questionId: qid, answerNumber: 5 }] } })), 'ALREADY_ANSWERED');

  const linked = await mk({ title: 'Satisfacción ticket' });
  const lq = (await api('GET', `/surveys/${linked.id}`, S.r1)).body.data.surveyQuestions[0].id;
  const myTicket = (await ticket(S.r1, { subject: 'Para encuesta' })).body.data.id, other = (await ticket(S.r2, { subject: 'De otro' })).body.data.id;
  assert.equal((await api('POST', `/surveys/${linked.id}/respond`, { ...S.r1, body: { pqrsRequestId: other, answers: [{ questionId: lq, answerNumber: 5 }] } })).status, 404);
  assert.equal((await api('POST', `/surveys/${linked.id}/respond`, { ...S.r1, body: { pqrsRequestId: myTicket, answers: [{ questionId: lq, answerNumber: 5 }] } })).status, 201);

  const future = await mk({ title: 'Próxima encuesta', startsAt: new Date(Date.now() + 86400e3).toISOString() });
  assert.ok(!(await api('GET', '/surveys', S.r1)).body.data.some((s) => s.id === future.id));       // aún no inicia
});
