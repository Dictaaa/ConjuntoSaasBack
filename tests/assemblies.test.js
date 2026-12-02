'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
process.env.NODE_ENV = 'test';
const app = require('../src/app');
const { adminExec, adminQuery, sequelize, adminSequelize } = require('../src/config/database');
const { client, mkUser } = require('./helpers');
const { addDays } = require('../src/core/tz');
const { businessDaysBetween } = require('../src/modules/assemblies/assemblies.service');

const sfx = crypto.randomBytes(3).toString('hex');
let server, api, login; const S = { att: {} };
const q = (sql, r) => adminQuery(sql, r);
const code = (res) => res.body.error && res.body.error.code;
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
const at = (days, hm = '18:00') => `${addDays(today, days)}T${hm}:00-05:00`;
const person = async (cx, n) => (await adminExec(`INSERT INTO persons (complex_id, document_number, first_name) VALUES (:c, :d, :n) RETURNING id`, { c: cx, d: `${n}${sfx}`, n }))[0].id;
const COEF = { 'A-101': 25, 'A-102': 25, 'A-103': 20, 'A-104': 20, 'A-105': 10 };

before(async () => {
  server = app.listen(0); ({ api, login } = client(`http://127.0.0.1:${server.address().port}`));
  const [plan] = await q(`SELECT id FROM plans WHERE code = 'professional'`);
  const mkCo = async (n) => {
    const [co] = await adminExec(`INSERT INTO management_companies (slug, legal_name, tax_id) VALUES (:s, :n, :t) RETURNING id`, { s: `a${n}-${sfx}`, n: `Empresa A${n}`, t: `10${n}1${sfx}` });
    await adminExec(`INSERT INTO subscriptions (company_id, plan_id, status) VALUES (:c, :p, 'active')`, { c: co.id, p: plan.id });
    return (await adminExec(`INSERT INTO complexes (company_id, slug, name, status) VALUES (:c, :s, :n, 'active') RETURNING id`, { c: co.id, s: `ca${n}-${sfx}`, n: `Conjunto A${n}` }))[0].id;
  };
  S.cx = await mkCo(1); S.cx2 = await mkCo(2);
  const em = (n) => `a.${n}.${sfx}@test.co`;
  for (const n of ['O1', 'O2', 'O3', 'O4', 'O5', 'PX', 'PC', 'RES', 'CA', 'CB', 'RESP']) S[n] = await person(S.cx, n);
  await mkUser(em('admin'), 'complex_admin', S.cx); await mkUser(em('other'), 'complex_admin', S.cx2);
  for (const n of ['O1', 'O2', 'O3', 'O4', 'PX']) await mkUser(em(n), 'owner', S.cx, null, S[n]);
  await mkUser(em('cm'), 'council_member', S.cx, null, S.PC); await mkUser(em('res'), 'resident', S.cx, null, S.RES);
  S.a = { token: await login(em('admin')), complex: S.cx }; S.other = { token: await login(em('other')), complex: S.cx2 };
  for (const n of ['O1', 'O2', 'O3', 'O4', 'PX']) S['t' + n] = { token: await login(em(n)), complex: S.cx };
  S.cm = { token: await login(em('cm')), complex: S.cx }; S.res = { token: await login(em('res')), complex: S.cx };
  S.U = {};
  for (const [code_, c] of Object.entries(COEF)) S.U[code_] = (await api('POST', '/units', { ...S.a, body: { code: code_, coefficient: c } })).body.data.id;
  [['A-101', 'O1'], ['A-102', 'O2'], ['A-103', 'O3'], ['A-104', 'O4'], ['A-105', 'O5']].forEach(() => {});
  for (const [u, p] of [['A-101', 'O1'], ['A-102', 'O2'], ['A-103', 'O3'], ['A-104', 'O4'], ['A-105', 'O5']]) await adminExec(`INSERT INTO unit_ownerships (complex_id, unit_id, person_id) VALUES (:c, :u, :p)`, { c: S.cx, u: S.U[u], p: S[p] });
  const inv = await api('POST', '/invoices', { ...S.a, body: { unitId: S.U['A-103'], issueDate: '2026-01-01', dueDate: '2026-01-10', items: [{ description: 'Administración vencida', unitPrice: 100000 }] } });
  await api('POST', `/invoices/${inv.body.data.id}/issue`, S.a);                                              // A-103 queda en mora
});
after(async () => { server.close(); await sequelize.close(); await adminSequelize.close(); });

const post = (who, path, body = {}) => api('POST', path, { ...who, body });
const checkIn = (asm, unit, person_, type = 'owner', who = S.a, extra = {}) => post(who, `/assemblies/${asm}/attendances`, { unitId: S.U[unit], attendeePersonId: S[person_], attendanceType: type, ...extra });

test('días hábiles de antelación: fines de semana y festivos no cuentan', () => {
  assert.equal(businessDaysBetween('2026-12-01', '2026-12-10', new Set()), 6);                                   // mié 2, jue 3, vie 4, lun 7, mar 8, mié 9
  assert.equal(businessDaysBetween('2026-12-01', '2026-12-10', new Set(['2026-12-08'])), 5);                     // 8 de diciembre es festivo
  assert.equal(businessDaysBetween('2026-12-05', '2026-12-06', new Set()), 0);
});

test('junta y borrador: solo asambleas de propietarios, validaciones y borrador oculto', async () => {
  assert.equal((await post(S.a, '/governing-body', { personId: S.O1, position: 'council_president', startDate: '2026-01-01' })).status, 201);
  assert.equal((await api('GET', '/governing-body?position=council_president', S.res)).body.meta.total, 1);        // cualquier residente ve quién preside
  assert.equal((await post(S.res, '/governing-body', { personId: S.O2, position: 'council_member', startDate: '2026-01-01' })).status, 403);

  const body = { title: 'Asamblea General Ordinaria 2026', fiscalYear: 2026, location: 'Salón comunal', firstCallAt: at(40), secondCallAt: at(41), presidentPersonId: S.O1,
    agenda: [{ title: 'Verificación del quórum' }, { title: 'Aprobación del presupuesto 2027', requiresVote: true }, { title: 'Elección del consejo', requiresVote: true }] };
  assert.equal((await post(S.a, '/assemblies', { ...body, assemblyType: 'council_meeting' })).status, 400);       // el consejo se rige por número de miembros
  assert.equal((await post(S.a, '/assemblies', { ...body, secondCallAt: at(39) })).status, 400);
  const c = await post(S.a, '/assemblies', body);
  assert.equal(c.status, 201); assert.match(c.body.data.assemblyNumber, /^AS-\d{4}$/); assert.equal(c.body.data.status, 'draft'); assert.equal(c.body.data.assemblyAgendaItems.length, 3); S.asm = c.body.data.id;
  assert.equal((await api('GET', '/assemblies', S.tO1)).body.meta.total, 0);                                      // el propietario no ve borradores
  assert.equal((await api('GET', `/assemblies/${S.asm}`, S.tO1)).status, 404);
  assert.equal((await post(S.cm, `/assemblies/${S.asm}/convene`)).status, 403);                                   // el consejo ve y vota, no convoca
});

test('convocatoria: antelación legal, coeficientes al 100 %, orden del día y censo congelado', async () => {
  const noPlace = await post(S.a, '/assemblies', { title: 'Sin lugar', firstCallAt: at(40), agenda: [{ title: 'Punto único' }] });
  assert.equal((await post(S.a, `/assemblies/${noPlace.body.data.id}/convene`)).status, 422);
  const virtual = await post(S.a, '/assemblies', { title: 'Virtual sin enlace', modality: 'virtual', location: 'Plataforma', firstCallAt: at(40), agenda: [{ title: 'Punto único' }] });
  assert.equal((await post(S.a, `/assemblies/${virtual.body.data.id}/convene`)).status, 422);
  const soon = await post(S.a, '/assemblies', { title: 'Muy pronto', location: 'Salón', firstCallAt: at(5), agenda: [{ title: 'Punto único' }] });
  const s = await post(S.a, `/assemblies/${soon.body.data.id}/convene`);
  assert.equal(code(s), 'NOTICE_TOO_SHORT'); assert.match(s.body.error.message, /15 días hábiles/);                 // ordinaria: 15 días hábiles
  const ext = await post(S.a, '/assemblies', { title: 'Extra pronto', assemblyType: 'extraordinary', location: 'Salón', firstCallAt: at(3), agenda: [{ title: 'Punto único' }] });
  assert.equal(code(await post(S.a, `/assemblies/${ext.body.data.id}/convene`)), 'NOTICE_TOO_SHORT');              // extraordinaria: 5 días

  await adminExec(`UPDATE units SET coefficient = 9 WHERE id = :u`, { u: S.U['A-105'] });                         // los coeficientes dejan de sumar 100
  assert.equal(code(await post(S.a, `/assemblies/${S.asm}/convene`)), 'COEFFICIENTS_INCOMPLETE');
  await adminExec(`UPDATE units SET coefficient = 10 WHERE id = :u`, { u: S.U['A-105'] });

  const cv = await post(S.a, `/assemblies/${S.asm}/convene`);
  assert.equal(cv.status, 200); const a = cv.body.data.assembly;
  assert.deepEqual([a.status, a.totalUnitsSnapshot, a.totalCoefficientSnapshot], ['convened', 5, '100.000000000']);
  assert.equal(cv.body.data.notified.created.in_app, 5);                                                           // los 5 propietarios fueron avisados
  assert.ok((await q(`SELECT 1 FROM notifications WHERE entity_id = :a AND person_id = :p AND title LIKE 'Convocatoria a asamblea ordinaria'`, { a: S.asm, p: S.O1 })).length === 1);
  assert.equal((await api('GET', '/assemblies', S.tO1)).body.meta.total, 1);                                       // ahora el propietario la ve
  assert.equal((await api('GET', `/assemblies/${S.asm}`, S.tO1)).body.data.counts, undefined);                    // sin datos internos
  assert.equal(code(await post(S.a, `/assemblies/${S.asm}/convene`)), 'NOT_CONVENABLE');
  const ag = await api('PUT', `/assemblies/${S.asm}/agenda`, { ...S.a, body: { items: [{ title: 'Quórum' }, { title: 'Presupuesto 2027', requiresVote: true }, { title: 'Elección de consejo', requiresVote: true }, { title: 'Proposiciones' }] } });
  assert.equal(ag.body.data.assemblyAgendaItems.length, 4);
});

test('poderes: quién puede otorgar, validación, límites por persona y revocación', async () => {
  const give = (who, body) => post(who, `/assemblies/${S.asm}/proxies`, body);
  assert.equal(code(await give(S.tO4, { unitId: S.U['A-104'], proxyPersonId: S.O4 })), 'SELF_PROXY');
  assert.equal(code(await give(S.tO1, { unitId: S.U['A-104'], proxyPersonId: S.PX })), 'NOT_OWNER');               // O1 no es dueño de A-104
  const ok = await give(S.tO4, { unitId: S.U['A-104'], proxyPersonId: S.PX }); assert.equal(ok.status, 201); S.px1 = ok.body.data.id;
  assert.equal(ok.body.data.status, 'pending');
  assert.equal(code(await give(S.tO4, { unitId: S.U['A-104'], proxyPersonId: S.O1 })), 'PROXY_EXISTS');
  assert.equal((await post(S.tO1, `/assemblies/${S.asm}/proxies/${S.px1}/validate`)).status, 403);                  // solo la administración valida
  assert.equal((await post(S.res, `/assemblies/${S.asm}/proxies`, { unitId: S.U['A-104'], proxyPersonId: S.PX })).status, 403);
  assert.equal((await api('GET', `/assemblies/${S.asm}/proxies`, S.tO2)).body.data.length, 0);                     // O2 no es parte
  assert.equal((await api('GET', `/assemblies/${S.asm}/proxies`, S.tPX)).body.data.length, 1);
  assert.equal(code(await checkIn(S.asm, 'A-104', 'PX', 'proxy')), 'NO_VALID_PROXY');                              // sin validar no entra
  assert.equal((await post(S.a, `/assemblies/${S.asm}/proxies/${S.px1}/validate`)).body.data.status, 'validated');
  assert.equal(code(await post(S.a, `/assemblies/${S.asm}/proxies/${S.px1}/validate`)), 'NOT_PENDING');

  await adminExec(`INSERT INTO complex_policies (complex_id, policy_key, value) VALUES (:c, 'assemblies.max_proxies_per_person', '1'::jsonb) ON CONFLICT (complex_id, policy_key) DO UPDATE SET value = '1'::jsonb`, { c: S.cx });
  assert.equal(code(await post(S.a, `/assemblies/${S.asm}/proxies`, { unitId: S.U['A-105'], grantorPersonId: S.O5, proxyPersonId: S.PX })), 'PROXY_LIMIT');   // el reglamento limita a 1
  await adminExec(`UPDATE complex_policies SET value = '0'::jsonb WHERE complex_id = :c AND policy_key = 'assemblies.max_proxies_per_person'`, { c: S.cx });
  const p2 = await post(S.a, `/assemblies/${S.asm}/proxies`, { unitId: S.U['A-105'], grantorPersonId: S.O5, proxyPersonId: S.PX }); assert.equal(p2.status, 201);
  assert.equal((await post(S.a, `/assemblies/${S.asm}/proxies/${p2.body.data.id}/reject`, { reason: 'Firma ilegible' })).body.data.status, 'rejected');
  const p3 = await post(S.a, `/assemblies/${S.asm}/proxies`, { unitId: S.U['A-105'], grantorPersonId: S.O5, proxyPersonId: S.PX });          // rechazado no bloquea uno nuevo
  assert.equal(p3.status, 201); await post(S.a, `/assemblies/${S.asm}/proxies/${p3.body.data.id}/validate`);
  const p4 = await post(S.a, `/assemblies/${S.asm}/proxies`, { unitId: S.U['A-103'], grantorPersonId: S.O3, proxyPersonId: S.O1 });
  assert.equal((await post(S.tO2, `/assemblies/${S.asm}/proxies/${p4.body.data.id}/revoke`)).status, 404);          // no es suyo
  assert.equal((await post(S.tO3, `/assemblies/${S.asm}/proxies/${p4.body.data.id}/revoke`)).body.data.status, 'revoked');
});

test('asistencia y quórum: primera convocatoria, mora sin voto y recalculo', async () => {
  assert.equal(code(await checkIn(S.asm, 'A-101', 'O1', 'owner', S.tO1)), 'STAFF_ONLY');                           // presencial: lo registra la administración
  assert.equal(code(await checkIn(S.asm, 'A-102', 'O1')), 'NOT_OWNER');
  const a1 = await checkIn(S.asm, 'A-101', 'O1'); assert.equal(a1.status, 201); S.att.A101 = a1.body.data.attendance.id;
  assert.deepEqual([a1.body.data.attendance.coefficient, a1.body.data.attendance.hasVotingRight, a1.body.data.quorum.presentPct, a1.body.data.quorum.met], ['25.000000000', true, 25, false]);
  assert.equal(code(await checkIn(S.asm, 'A-101', 'O1')), 'ALREADY_PRESENT');
  assert.equal(code(await post(S.a, `/assemblies/${S.asm}/proxies`, { unitId: S.U['A-101'], grantorPersonId: S.O1, proxyPersonId: S.PX })), 'UNIT_ALREADY_PRESENT');

  const st = await post(S.a, `/assemblies/${S.asm}/start`); assert.equal(st.body.data.status, 'in_progress');
  const px4 = await checkIn(S.asm, 'A-104', 'PX', 'proxy'); S.att.A104 = px4.body.data.attendance.id;
  assert.deepEqual([px4.body.data.quorum.presentPct, px4.body.data.quorum.met, px4.body.data.attendance.proxyId], [45, false, S.px1]);
  const px5 = await checkIn(S.asm, 'A-105', 'PX', 'proxy'); S.att.A105 = px5.body.data.attendance.id;
  assert.deepEqual([px5.body.data.quorum.presentPct, px5.body.data.quorum.met], [55, true]);                       // supera el 50 %

  const o3 = await checkIn(S.asm, 'A-103', 'O3'); S.att.A103 = o3.body.data.attendance.id;
  assert.equal(o3.body.data.attendance.hasVotingRight, false); assert.match(o3.body.data.attendance.votingRestrictionReason, /Cartera vencida/);
  const o2 = await checkIn(S.asm, 'A-102', 'O2'); S.att.A102 = o2.body.data.attendance.id;
  const q1 = (await api('GET', `/assemblies/${S.asm}/quorum`, S.a)).body.data;
  assert.deepEqual([q1.presentPct, q1.presentUnits, q1.votingUnits, q1.withoutVote, q1.met, q1.call], [100, 5, 4, 1, true, 'first']);
  assert.ok(q1.quorumReachedAt && q1.history.length >= 5);

  await adminExec(`INSERT INTO complex_policies (complex_id, policy_key, value) VALUES (:c, 'assemblies.arrears_count_for_quorum', 'false'::jsonb) ON CONFLICT (complex_id, policy_key) DO UPDATE SET value = 'false'::jsonb`, { c: S.cx });
  assert.equal((await api('GET', `/assemblies/${S.asm}/quorum`, S.a)).body.data.presentPct, 80);                  // sin contar a quien está en mora
  await adminExec(`UPDATE complex_policies SET value = 'true'::jsonb WHERE complex_id = :c AND policy_key = 'assemblies.arrears_count_for_quorum'`, { c: S.cx });
  assert.equal((await api('GET', `/assemblies/${S.asm}/minutes`, S.tO1)).status, 409);                            // el acta se publica al terminar
  assert.equal((await api('GET', `/assemblies/${S.asm}/attendances`, S.tO1)).status, 403);
  const list = (await api('GET', `/assemblies/${S.asm}/attendances`, S.a)).body.data.summary;
  assert.deepEqual([list.total, list.withVote, list.withoutVote, list.proxies, list.coefficient], [5, 4, 1, 2, '100.000000000']);
});

test('votación por mayoría simple: ponderada por coeficiente, solo con derecho a voto y resultados al cerrar', async () => {
  const c = await post(S.a, `/assemblies/${S.asm}/votings`, { title: 'Aprobar presupuesto 2027' });
  assert.equal(c.status, 201); S.v1 = c.body.data.id; const [fav, con] = c.body.data.votingOptions.map((o) => o.id);
  assert.deepEqual(c.body.data.votingOptions.map((o) => o.label), ['A favor', 'En contra', 'Abstención']);
  assert.equal((await api('GET', `/votings/${S.v1}`, S.tO1)).status, 404);                                        // borrador oculto
  assert.equal((await post(S.tO1, `/votings/${S.v1}/open`)).status, 403);
  assert.equal(code(await post(S.a, `/votings/${S.v1}/vote`, { optionId: fav })), 'NOT_OPEN');

  await post(S.a, `/assemblies/${S.asm}/attendances/${S.att.A101}/check-out`);                                    // sale quien aportaba el quórum
  await post(S.a, `/assemblies/${S.asm}/attendances/${S.att.A102}/check-out`);
  await post(S.a, `/assemblies/${S.asm}/attendances/${S.att.A103}/check-out`);
  assert.equal(code(await post(S.a, `/votings/${S.v1}/open`)), 'NO_QUORUM');                                      // 30 % presente: no se puede votar
  for (const u of ['A101', 'A102', 'A103']) await adminExec(`UPDATE assembly_attendances SET checked_out_at = NULL WHERE id = :i`, { i: S.att[u] });
  const op = await post(S.a, `/votings/${S.v1}/open`); assert.equal(op.body.data.status, 'open');

  const vote = (who, optionId, extra = {}) => post(who, `/votings/${S.v1}/vote`, { optionId, ...extra });
  assert.equal((await vote(S.res, fav)).status, 403);
  assert.equal(code(await vote(S.tO4, fav)), 'NOT_PRESENT');                                                     // O4 dio poder: no está presente él
  assert.equal(code(await vote(S.tO3, fav)), 'NO_VOTING_RIGHT');                                                 // moroso: voz sin voto
  assert.equal((await vote(S.tO1, fav, { unitIds: [S.U['A-102']] })).status, 403);                                // no es su unidad
  assert.equal((await vote(S.tO1, fav)).body.data.cast, 1);
  const px = await vote(S.tPX, fav); assert.deepEqual([px.body.data.cast, px.body.data.units.sort()], [2, ['A-104', 'A-105']]);   // el apoderado vota por sus dos unidades
  assert.equal(code(await vote(S.tPX, con)), 'ALREADY_VOTED');
  assert.equal((await vote(S.tO2, con)).body.data.cast, 1);
  assert.equal(code(await post(S.a, `/votings/${S.v1}/manual-vote`, { attendanceId: S.att.A104, optionId: con })), 'ALREADY_VOTED');
  assert.equal(code(await post(S.a, `/votings/${S.v1}/manual-vote`, { attendanceId: S.att.A103, optionId: con })), 'NO_VOTING_RIGHT');

  assert.equal(code(await api('GET', `/votings/${S.v1}/results`, S.tO1)), 'RESULTS_NOT_PUBLIC');               // no se publica en vivo
  const part = (await api('GET', `/votings/${S.v1}/participation`, S.a)).body.data; assert.deepEqual([part.eligible, part.voted, part.pending.length], [4, 4, 0]);
  const mine = (await api('GET', `/votings/${S.v1}`, S.tPX)).body.data.myBallots; assert.ok(mine.length === 2 && mine.every((b) => b.voted && b.canVote));
  const live = (await api('GET', `/votings/${S.v1}/results`, S.a)).body.data; assert.equal(live.outcome.provisional, true);

  const cl = await post(S.a, `/votings/${S.v1}/close`);
  const r = cl.body.data.results; assert.equal(r.outcome.result, 'approved');
  assert.deepEqual([r.totals.eligibleWeight, r.totals.castWeight, r.options[0].weight, r.options[0].votes, r.options[0].pctOfEligible, r.options[1].weight], ['80.000000000', '80.000000000', '55.000000000', 3, 68.75, '25.000000000']);
  assert.match(r.outcome.notes, /68\.75%/); assert.ok(cl.body.data.decisionId);                                    // 55 de 80 = 68,75 %: aprobada; queda como decisión
  assert.equal(code(await vote(S.tO1, fav)), 'NOT_OPEN');
  const pub = (await api('GET', `/votings/${S.v1}/results`, S.tO1)).body.data; assert.equal(pub.outcome.result, 'approved');   // ya es público
  const nominal = (await api('GET', `/votings/${S.v1}/votes`, S.a)).body.data; assert.equal(nominal.length, 4); assert.equal(nominal.filter((x) => x.isProxyVote).length, 2);
  assert.equal((await api('GET', `/votings/${S.v1}/votes`, S.tO1)).status, 403);
});

test('mayorías en el límite: 70 % exacto, requerido 75 %, 50 % exacto, empate y unanimidad', async () => {
  const run = async (body, ballots) => {
    const v = (await post(S.a, `/assemblies/${S.asm}/votings`, body)).body.data;
    await post(S.a, `/votings/${v.id}/open`);
    for (const [unit, idx] of ballots) assert.equal((await post(S.a, `/votings/${v.id}/manual-vote`, { attendanceId: S.att[unit], optionId: v.votingOptions[idx].id })).status, 201);
    return (await post(S.a, `/votings/${v.id}/close`)).body.data;
  };
  const b70 = [['A101', 0], ['A102', 0], ['A104', 0], ['A105', 1]];                                                // a favor: 25 + 25 + 20 = 70 de 100
  const q70 = await run({ title: 'Cuota extraordinaria', votingType: 'qualified_70', legalBasis: 'Reglamento de P.H.' }, b70);
  assert.equal(q70.results.outcome.result, 'approved'); assert.equal(q70.results.options[0].pctOfTotal, 70);     // 70 % exacto cumple (≥ 70)
  const q75 = await run({ title: 'Reforma con 75 %', votingType: 'qualified_70', requiredMajorityPct: 75 }, b70);
  assert.equal(q75.results.outcome.result, 'rejected');
  const cm = await run({ title: 'Mayoría de coeficientes', votingType: 'coefficient_majority' }, [['A101', 0], ['A102', 0], ['A104', 1], ['A105', 1]]);   // 50 % exacto: no es "más de la mitad"
  assert.equal(cm.results.outcome.result, 'rejected');
  const cm2 = await run({ title: 'Mayoría de coeficientes 2', votingType: 'coefficient_majority' }, [['A101', 0], ['A102', 0], ['A105', 0]]);              // 60 %
  assert.equal(cm2.results.outcome.result, 'approved');
  const tie = await run({ title: 'Empate', votingType: 'simple_majority' }, [['A101', 0], ['A102', 1]]);
  assert.equal(tie.results.outcome.result, 'tie'); assert.equal(tie.decisionId, null);
  const un = await run({ title: 'Unanimidad sin el moroso', votingType: 'unanimity' }, [['A101', 0], ['A102', 0], ['A104', 0], ['A105', 0]]);              // 80 % de 100: A-103 no puede votar
  assert.equal(un.results.outcome.result, 'rejected');
  assert.equal((await post(S.a, `/assemblies/${S.asm}/votings`, { title: 'Mal', votingType: 'qualified_70', voteBasis: 'unit' })).status, 422);
  assert.equal((await post(S.a, `/assemblies/${S.asm}/votings`, { title: 'Mal2', votingType: 'simple_majority', requiredMajorityPct: 60 })).status, 422);
  assert.equal((await post(S.a, `/assemblies/${S.asm}/votings`, { title: 'Mal3', votingType: 'simple_majority', options: [{ label: 'a' }, { label: 'b' }, { label: 'c' }] })).status, 422);   // aprobación = 2 opciones
});

test('elección, voto secreto, un voto por persona y consulta informativa', async () => {
  const el = (await post(S.a, `/assemblies/${S.asm}/votings`, { title: 'Elegir presidente del consejo', votingType: 'election', options: [
    { label: 'Candidato A', candidatePersonId: S.CA }, { label: 'Candidato B', candidatePersonId: S.CB }, { label: 'Voto en blanco', optionKind: 'blank' }] })).body.data;
  await post(S.a, `/votings/${el.id}/open`);
  const o = el.votingOptions; const mv = (u, i) => post(S.a, `/votings/${el.id}/manual-vote`, { attendanceId: S.att[u], optionId: o[i].id });
  await mv('A101', 0); await mv('A102', 1); await mv('A104', 0); await mv('A105', 2);
  const r = (await post(S.a, `/votings/${el.id}/close`)).body.data;
  assert.equal(r.results.outcome.result, 'approved'); assert.match(r.results.outcome.notes, /Elegido: Candidato A/);          // 45 vs 25
  assert.ok((await api('GET', `/assemblies/${S.asm}/decisions`, S.tO1)).body.data.some((d) => d.title.includes('Candidato A')));

  const sec = (await post(S.a, `/assemblies/${S.asm}/votings`, { title: 'Voto secreto sobre la fachada', isSecret: true })).body.data;
  await post(S.a, `/votings/${sec.id}/open`);
  await post(S.tO1, `/votings/${sec.id}/vote`, { optionId: sec.votingOptions[0].id });
  assert.equal(code(await api('GET', `/votings/${sec.id}/votes`, S.a)), 'SECRET_VOTING');                         // ni la administración ve votos individuales
  assert.equal((await api('GET', `/votings/${sec.id}/participation`, S.a)).body.data.voted, 1);                   // sí se sabe quién ya votó (no por quién)
  await post(S.a, `/votings/${sec.id}/cancel`, { reason: 'Se repite con papeleta' });

  const pb = (await post(S.a, `/assemblies/${S.asm}/votings`, { title: 'Un voto por persona', voteBasis: 'person' })).body.data;
  await post(S.a, `/votings/${pb.id}/open`);
  const w = await post(S.tPX, `/votings/${pb.id}/vote`, { optionId: pb.votingOptions[0].id });
  assert.equal(w.body.data.cast, 1);                                                                              // aunque represente 2 unidades
  assert.equal(code(await post(S.tPX, `/votings/${pb.id}/vote`, { optionId: pb.votingOptions[0].id })), 'ALREADY_VOTED');
  const pr = (await post(S.a, `/votings/${pb.id}/close`)).body.data.results; assert.deepEqual([pr.totals.castWeight, pr.totals.eligibleWeight], ['1', '3']);   // 3 personas con voto: O1, O2, PX

  const inf = (await post(S.a, `/assemblies/${S.asm}/votings`, { title: '¿Preferiría jornada de sábado?', votingType: 'informative', options: [{ label: 'Sí' }, { label: 'No' }] })).body.data;
  await post(S.a, `/votings/${inf.id}/open`); await post(S.a, `/votings/${inf.id}/manual-vote`, { attendanceId: S.att.A101, optionId: inf.votingOptions[0].id });
  const ir = (await post(S.a, `/votings/${inf.id}/close`)).body.data; assert.deepEqual([ir.results.outcome.result, ir.decisionId], ['pending', null]);
});

test('pago del moroso: recálculo del voto y unanimidad con el 100 %', async () => {
  assert.equal(code(await post(S.a, `/assemblies/${S.asm}/attendances/${S.att.A101}/voting-right`, { hasVotingRight: false, reason: 'Intento de retirarlo' })), 'HAS_VOTES');
  const pay = await post(S.a, '/payments', { unitId: S.U['A-103'], amount: 100000, autoConfirm: true }); assert.equal(pay.status, 201);
  const rc = await post(S.a, `/assemblies/${S.asm}/attendances/${S.att.A103}/recheck`);
  assert.equal(rc.body.data.attendance.hasVotingRight, true); assert.equal(rc.body.data.attendance.votingRestrictionReason, null);
  const v = (await post(S.a, `/assemblies/${S.asm}/votings`, { title: 'Aprobación unánime del reglamento', votingType: 'unanimity' })).body.data;
  await post(S.a, `/votings/${v.id}/open`);
  for (const u of ['A101', 'A102', 'A103', 'A104', 'A105']) await post(S.a, `/votings/${v.id}/manual-vote`, { attendanceId: S.att[u], optionId: v.votingOptions[0].id });
  const r = (await post(S.a, `/votings/${v.id}/close`)).body.data.results;
  assert.deepEqual([r.outcome.result, r.options[0].pctOfTotal], ['approved', 100]);                               // ahora sí suman 100 %
  const ov = await post(S.a, `/assemblies/${S.asm}/attendances/${S.att.A105}/voting-right`, { hasVotingRight: false, reason: 'Decisión de la administración' });
  assert.equal(code(ov), 'HAS_VOTES');
});

test('decisiones con seguimiento, vencimiento y tarifa aprobada por la asamblea', async () => {
  const ds = (await api('GET', `/assemblies/${S.asm}/decisions`, S.a)).body.data;
  assert.ok(ds.length >= 4); assert.ok(ds.every((d) => /^AS-\d{4}-D\d+$/.test(d.decisionNumber)));
  const d = ds.find((x) => x.title.startsWith('Aprobado: Aprobar presupuesto')); S.dec = d.id;
  assert.equal((await api('PATCH', `/assembly-decisions/${S.dec}`, { ...S.tO1, body: { status: 'completed' } })).status, 403);
  const up = await api('PATCH', `/assembly-decisions/${S.dec}`, { ...S.a, body: { responsiblePersonId: S.RESP, dueDate: addDays(today, 30) } });
  assert.equal(up.body.data.responsiblePerson.fullName.includes('RESP'), true);
  const f = await post(S.a, `/assembly-decisions/${S.dec}/followups`, { note: 'Se publicó el presupuesto en la cartelera', progressPct: 40 });
  assert.deepEqual([f.body.data.status, f.body.data.progressPct, f.body.data.followups.length], ['in_progress', 40, 1]);
  assert.equal(code(await api('PATCH', `/assembly-decisions/${S.dec}`, { ...S.a, body: { status: 'completed' } })), undefined);
  assert.equal(code(await api('PATCH', `/assembly-decisions/${S.dec}`, { ...S.a, body: { status: 'pending' } })), 'INVALID_TRANSITION');   // completada es final

  const m = await post(S.a, `/assemblies/${S.asm}/decisions`, { title: 'Cambiar luminarias del parqueadero', responsiblePersonId: S.RESP, dueDate: addDays(today, 10) });
  assert.equal(m.status, 201); assert.ok((await q(`SELECT 1 FROM notifications WHERE entity_id = :d AND person_id = :p`, { d: m.body.data.id, p: S.RESP })).length >= 1);
  await adminExec(`UPDATE assembly_decisions SET due_date = :d WHERE id = :i`, { d: addDays(today, -3), i: m.body.data.id });
  await require('../src/jobs/markOverdueDecisions.job').run();
  assert.equal((await api('GET', `/assembly-decisions/${m.body.data.id}`, S.a)).body.data.status, 'overdue');
  assert.ok((await api('GET', '/assembly-decisions?overdue=true', S.a)).body.data.some((x) => x.id === m.body.data.id));

  const adm = (await api('GET', '/fee-concepts', S.a)).body.data.find((c) => c.code === 'ADM');
  const fee = (body) => api('POST', '/fee-schedules', { ...S.a, body: { feeConceptId: adm.id, name: 'Cuota 2027', validFrom: '2027-01-01', totalAmount: 10000000, ...body } });
  assert.equal((await fee({ approvedInAssemblyId: S.asm })).status, 201);                                         // tarifa aprobada en esta asamblea
  assert.equal((await fee({ validFrom: '2028-01-01', approvedInAssemblyId: crypto.randomUUID() })).status, 404);   // una asamblea ajena no sirve
});

test('segunda convocatoria, votación sin quórum y cierre de la asamblea', async () => {
  const v = (await post(S.a, `/assemblies/${S.asm}/votings`, { title: 'Votación que pierde el quórum' })).body.data;
  await post(S.a, `/votings/${v.id}/open`);
  assert.equal(code(await post(S.a, `/assemblies/${S.asm}/end`)), 'OPEN_VOTINGS');
  for (const u of ['A102', 'A103', 'A104', 'A105']) await post(S.a, `/assemblies/${S.asm}/attendances/${S.att[u]}/check-out`);   // queda solo A-101 (25 %)
  const closed = (await post(S.a, `/votings/${v.id}/close`)).body.data;
  assert.equal(closed.results.outcome.result, 'no_quorum'); assert.match(closed.results.outcome.notes, /Sin quórum al cierre/); assert.equal(closed.decisionId, null);

  await adminExec(`UPDATE assemblies SET second_call_at = now() - interval '1 hour' WHERE id = :a`, { a: S.asm });
  const q1 = (await api('GET', `/assemblies/${S.asm}/quorum`, S.a)).body.data;
  assert.deepEqual([q1.call, q1.met, q1.presentUnits], ['second', false, 1]);                                      // segunda convocatoria: plural = al menos 2 propietarios
  await adminExec(`UPDATE assembly_attendances SET checked_out_at = NULL WHERE id = :i`, { i: S.att.A105 });
  const q2 = (await api('GET', `/assemblies/${S.asm}/quorum`, S.a)).body.data;
  assert.deepEqual([q2.call, q2.presentPct, q2.met], ['second', 35, true]);                                        // 35 % basta en segunda convocatoria

  const end = await post(S.a, `/assemblies/${S.asm}/end`); assert.equal(end.body.data.status, 'completed'); assert.ok(end.body.data.endedAt);
  assert.equal(code(await checkIn(S.asm, 'A-102', 'O2')), 'NOT_OPEN');
  assert.equal(code(await api('PATCH', `/assemblies/${S.asm}`, { ...S.a, body: { title: 'Nuevo título' } })), 'NOT_EDITABLE');
  assert.equal((await api('PATCH', `/assemblies/${S.asm}`, { ...S.a, body: { notes: 'Acta firmada por el presidente' } })).status, 200);
});

test('acta: la administración la ve siempre; los propietarios al terminar', async () => {
  const m = (await api('GET', `/assemblies/${S.asm}/minutes`, S.tO1)).body.data;
  assert.equal(m.assembly.status, 'completed'); assert.equal(m.attendance.length, 5); assert.equal(m.proxies.length, 4);
  assert.ok(m.quorum.timeline.length >= 8 && m.quorum.reachedAt);
  assert.ok(m.votings.length >= 10 && m.votings.every((x) => x.outcome && x.options));
  assert.equal(m.votings.find((x) => x.voting.title === 'Cuota extraordinaria').outcome.result, 'approved');
  assert.ok(m.decisions.length >= 5); assert.equal(m.agenda.length, 4);
  assert.ok(m.attendance.find((x) => x.unit === 'A-103' && x.reason === null));                                    // tras pagar, su derecho quedó registrado
  assert.equal((await api('GET', `/assemblies/${S.asm}/minutes`, S.a)).status, 200);
});

test('asamblea virtual: auto-registro del propietario, aplazar y cancelar', async () => {
  const v = await post(S.a, '/assemblies', { title: 'Asamblea extraordinaria virtual', assemblyType: 'extraordinary', modality: 'virtual', meetingUrl: 'https://meet.example.com/abc', location: 'Virtual',
    firstCallAt: at(10), agenda: [{ title: 'Punto único', requiresVote: true }] });
  const id = v.body.data.id; assert.equal((await post(S.a, `/assemblies/${id}/convene`)).status, 200);              // extraordinaria: 10 días > 5
  const self = await checkIn(id, 'A-101', 'O1', 'owner', S.tO1); assert.equal(self.status, 201); assert.equal(self.body.data.attendance.isVirtual, true);
  assert.equal(code(await checkIn(id, 'A-102', 'O2', 'owner', S.tO1)), 'NOT_YOURSELF');
  assert.equal(code(await checkIn(id, 'A-102', 'O2', 'legal_representative', S.tO2)), 'STAFF_ONLY');
  assert.equal((await checkIn(id, 'A-102', 'O3', 'owner', S.a)).status, 422);                                      // O3 no es dueño de A-102

  assert.equal((await post(S.a, `/assemblies/${id}/postpone`, { reason: 'Falla de la plataforma' })).body.data.status, 'postponed');
  assert.equal(code(await post(S.a, `/assemblies/${id}/start`)), 'NOT_CONVENED');
  assert.equal((await post(S.a, `/assemblies/${id}/convene`)).status, 200);                                        // se vuelve a convocar
  assert.equal((await post(S.a, `/assemblies/${id}/cancel`, { reason: 'Ya no es necesaria' })).body.data.status, 'cancelled');
  assert.equal(code(await post(S.a, `/assemblies/${id}/convene`)), 'NOT_CONVENABLE');
  const d = await post(S.a, '/assemblies', { title: 'Borrador a aplazar', firstCallAt: at(60), agenda: [{ title: 'Uno' }] });
  assert.equal(code(await post(S.a, `/assemblies/${d.body.data.id}/postpone`, { reason: 'No aplica' })), 'INVALID_TRANSITION');
  assert.equal((await api('DELETE', `/assemblies/${d.body.data.id}`, S.a)).status, 204);
});

test('aislamiento: otro conjunto no ve asambleas, votaciones ni decisiones', async () => {
  assert.equal(code(await api('GET', '/assemblies', { token: S.other.token, complex: S.cx })), 'NO_MEMBERSHIP');
  assert.equal((await api('GET', '/assemblies', S.other)).body.meta.total, 0);
  assert.equal((await api('GET', `/assemblies/${S.asm}`, S.other)).status, 404);
  assert.equal((await api('GET', `/votings/${S.v1}/results`, S.other)).status, 404);
  assert.equal((await post(S.other, `/votings/${S.v1}/vote`, { optionId: crypto.randomUUID() })).status, 404);
  assert.equal((await api('GET', `/assembly-decisions/${S.dec}`, S.other)).status, 404);
  assert.equal((await api('GET', '/governing-body', S.other)).body.meta.total, 0);
});
