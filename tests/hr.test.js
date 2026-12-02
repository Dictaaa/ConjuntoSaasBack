'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
process.env.NODE_ENV = 'test';
const app = require('../src/app');
const { adminExec, adminQuery, sequelize, adminSequelize } = require('../src/config/database');
const { client, mkUser } = require('./helpers');
const { addDays, localParts, dowOf } = require('../src/core/tz');
const { addInterval } = require('../src/core/dates');

const sfx = crypto.randomBytes(3).toString('hex');
let server, api, login; const S = {};
const q = (sql, r) => adminQuery(sql, r);
const code = (res) => res.body.error && res.body.error.code;
const TZ = 'America/Bogota';
const today = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const hire = addInterval(today, -1, 'year');
const person = async (cx, n) => (await adminExec(`INSERT INTO persons (complex_id, document_number, first_name, last_name, email) VALUES (:c, :d, :n, 'Empleado', :e) RETURNING id`, { c: cx, d: `${n}${sfx}`, n, e: `${n}.${sfx}@test.co` }))[0].id;
const post = (who, path, body = {}) => api('POST', path, { ...who, body });
const nextMonday = () => { let d = addDays(today, 1); while (dowOf(d) !== 1) d = addDays(d, 1); return d; };

before(async () => {
  server = app.listen(0); ({ api, login } = client(`http://127.0.0.1:${server.address().port}`));
  const [plan] = await q(`SELECT id FROM plans WHERE code = 'professional'`);
  const mkCo = async (n) => {
    const [co] = await adminExec(`INSERT INTO management_companies (slug, legal_name, tax_id) VALUES (:s, :n, :t) RETURNING id`, { s: `h${n}-${sfx}`, n: `Empresa H${n}`, t: `70${n}1${sfx}` });
    await adminExec(`INSERT INTO subscriptions (company_id, plan_id, status) VALUES (:c, :p, 'active')`, { c: co.id, p: plan.id });
    return (await adminExec(`INSERT INTO complexes (company_id, slug, name, status) VALUES (:c, :s, :n, 'active') RETURNING id`, { c: co.id, s: `ch${n}-${sfx}`, n: `Conjunto H${n}` }))[0].id;
  };
  S.cx = await mkCo(1); S.cx2 = await mkCo(2);
  const em = (n) => `h.${n}.${sfx}@test.co`;
  for (const n of ['E1', 'E2', 'E3', 'E4', 'E5', 'E6']) S['P' + n] = await person(S.cx, n);
  await mkUser(em('admin'), 'complex_admin', S.cx); await mkUser(em('acc'), 'accountant', S.cx); await mkUser(em('res'), 'resident', S.cx); await mkUser(em('other'), 'complex_admin', S.cx2);
  S.uE1 = await mkUser(em('e1'), 'employee', S.cx, null, S.PE1); S.uE2 = await mkUser(em('e2'), 'employee', S.cx, null, S.PE2);
  S.a = { token: await login(em('admin')), complex: S.cx }; S.acc = { token: await login(em('acc')), complex: S.cx }; S.res = { token: await login(em('res')), complex: S.cx };
  S.e1 = { token: await login(em('e1')), complex: S.cx }; S.e2 = { token: await login(em('e2')), complex: S.cx }; S.other = { token: await login(em('other')), complex: S.cx2 };
  // parámetros laborales FICTICIOS (el conjunto debe cargar los decretados cada año)
  await adminExec(`INSERT INTO complex_policies (complex_id, policy_key, value) VALUES (:c, 'payroll.params', '{"smmlv":1500000,"transportAllowance":200000}'::jsonb)`, { c: S.cx });
  S.pos = (await post(S.a, '/job-positions', { code: 'vig', name: 'Vigilante', category: 'security' })).body.data.id;
  S.ap = (await post(S.a, '/access-points', { code: 'port1', name: 'Portería principal', accessPointType: 'main_gate' })).body.data.id;
  const emp = async (n, codeE, extra = {}) => (await post(S.a, '/employees', { personId: S['P' + n], employeeCode: codeE, ...extra })).body.data.id;
  S.E1 = await emp('E1', 'EMP-1', { userId: S.uE1 }); S.E2 = await emp('E2', 'EMP-2', { userId: S.uE2 }); S.E3 = await emp('E3', 'EMP-3'); S.E4 = await emp('E4', 'EMP-4'); S.E5 = await emp('E5', 'EMP-5'); S.E6 = await emp('E6', 'EMP-6');
  const sh = (await api('GET', '/work-shifts?limit=50', S.a)).body.data; S.sh = Object.fromEntries(sh.map((s) => [s.code, s.id]));
});
after(async () => { server.close(); await sequelize.close(); await adminSequelize.close(); });

const contract = (body) => post(S.a, '/employment-contracts', { contractType: 'indefinite', ...body });

test('contratos: reglas del término, prueba, salario mínimo y quién ve los salarios', async () => {
  const mk = (n, b) => contract({ employeeId: S[n], startDate: hire, baseSalary: 1800000, ...b });
  assert.equal((await mk('E3', { contractType: 'fixed_term' })).status, 422);                                      // a término fijo sin fecha final
  assert.equal((await mk('E3', { endDate: addDays(today, 30) })).status, 422);                                     // indefinido con fecha final
  assert.equal(code(await mk('E3', { trialPeriodEnd: addInterval(hire, 3, 'month') })), 'TRIAL_TOO_LONG');         // prueba máxima de 2 meses
  assert.equal((await mk('E3', { salaryType: 'integral', baseSalary: 20000000, receivesTransportAllowance: true })).status, 422);
  assert.equal(code(await mk('E3', { baseSalary: 1400000 })), 'SALARY_BELOW_MINIMUM');
  assert.equal(code(await mk('E3', { salaryType: 'integral', baseSalary: 15000000 })), 'SALARY_BELOW_MINIMUM');  // integral: mínimo 13 SMMLV

  const c1 = await mk('E1', { positionId: S.pos, trialPeriodEnd: addInterval(hire, 2, 'month'), arlRiskClass: 1 });
  assert.equal(c1.status, 201); assert.equal(c1.body.data.status, 'active'); S.c1 = c1.body.data.id;
  assert.equal((await api('GET', `/employees/${S.E1}/history`, S.a)).body.data[0].eventType, 'hire');
  assert.equal(code(await mk('E1', { baseSalary: 2500000 })), 'ACTIVE_CONTRACT_EXISTS');
  const dr = await mk('E1', { status: 'draft' }); assert.equal(dr.body.data.status, 'draft');
  assert.equal(code(await post(S.a, `/employment-contracts/${dr.body.data.id}/activate`)), 'ACTIVE_CONTRACT_EXISTS');

  S.c2 = (await contract({ employeeId: S.E2, contractType: 'fixed_term', startDate: addInterval(today, -6, 'month'), endDate: addDays(today, 25), baseSalary: 1600000 })).body.data.id;
  S.c4 = (await contract({ employeeId: S.E4, startDate: '2026-01-01', baseSalary: 1600000 })).body.data.id;
  S.c5 = (await contract({ employeeId: S.E5, startDate: hire, baseSalary: 20000000, salaryType: 'integral', receivesTransportAllowance: false })).body.data.id;
  S.c6 = (await contract({ employeeId: S.E6, startDate: addDays(today, -50), baseSalary: 1500000, trialPeriodEnd: addDays(today, 10) })).body.data.id;

  assert.equal((await api('GET', '/employment-contracts', S.acc)).status, 200);                                    // contabilidad ve contratos
  assert.equal((await api('GET', '/employment-contracts', S.e1)).status, 403);                                     // un empleado no ve los de los demás
  assert.equal((await api('GET', '/employment-contracts', S.res)).status, 403);
  const me = (await api('GET', '/employees/me', S.e1)).body.data;
  assert.equal(me.activeContract.baseSalary, '1800000.00');                                                        // el empleado sí ve el suyo
  assert.equal((await api('GET', `/employees/${S.E1}/profile`, S.acc)).body.data.activeContract.baseSalary, '1800000.00');
  assert.equal((await api('GET', `/employees/${S.E1}/profile`, S.e2)).status, 403);                                // otro empleado no ve este perfil
  assert.equal((await api('GET', '/employees/me', S.a)).status, 404);                                              // el administrador no es empleado
});

test('salario, renovaciones a término fijo, vencimientos y retiro', async () => {
  assert.equal(code(await post(S.a, `/employment-contracts/${S.c1}/salary-change`, { newSalary: 2000000, effectiveDate: addDays(today, 5), reason: 'Aumento programado' })), 'FUTURE_CHANGE');
  assert.equal(code(await post(S.a, `/employment-contracts/${S.c1}/salary-change`, { newSalary: 1400000, effectiveDate: today, reason: 'Rebaja inválida' })), 'SALARY_BELOW_MINIMUM');
  assert.equal(code(await api('PATCH', `/employment-contracts/${S.c1}`, { ...S.a, body: { baseSalary: 2000000 } })), 'USE_SALARY_CHANGE');
  const sc = await post(S.a, `/employment-contracts/${S.c1}/salary-change`, { newSalary: 2000000, effectiveDate: today, reason: 'Aumento por desempeño' });
  assert.equal(sc.body.data.baseSalary, '2000000.00');
  const ev = (await api('GET', `/employees/${S.E1}/history`, S.a)).body.data.find((e) => e.eventType === 'salary_change');
  assert.deepEqual([ev.fromValue.baseSalary, ev.toValue.baseSalary], ['1800000.00', '2000000']);                    // queda el valor anterior y el nuevo

  const exp = (await api('GET', '/employment-contracts/expiring?days=60', S.a)).body.data.find((c) => c.id === S.c2);
  assert.deepEqual([exp.daysToEnd, exp.noticeOverdue, exp.noticeDeadline], [25, true, addDays(today, -5)]);          // el preaviso de 30 días ya pasó
  let cur = S.c2;
  for (let i = 1; i <= 3; i++) {
    const r = await post(S.a, `/employment-contracts/${cur}/renew`); assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await api('GET', `/employment-contracts/${cur}`, S.a)).body.data.status, 'renewed'); cur = r.body.data.id;
  }
  const start4 = addDays((await api('GET', `/employment-contracts/${cur}`, S.a)).body.data.endDate, 1);
  assert.equal(code(await post(S.a, `/employment-contracts/${cur}/renew`, { newEndDate: addDays(start4, 100) })), 'RENEWAL_MIN_TERM');   // la 4.ª prórroga no puede ser < 1 año
  const r4 = await post(S.a, `/employment-contracts/${cur}/renew`, { newEndDate: addDays(start4, 400), newSalary: 1700000 });
  assert.equal(r4.status, 201); assert.equal(r4.body.data.baseSalary, '1700000.00'); S.c2 = r4.body.data.id;
  assert.equal(code(await post(S.a, `/employment-contracts/${S.c1}/renew`)), 'NOT_RENEWABLE');                    // el indefinido no se renueva

  const tomorrow = addDays(today, 1);
  assert.equal((await post(S.a, '/employee-shifts', { employeeId: S.E4, shiftId: S.sh.DIA, workDate: tomorrow })).status, 201);
  assert.equal(code(await post(S.res, `/employees/${S.E4}/terminate`, { terminationDate: today, reason: 'Intento no autorizado' })), 'PERMISSION_DENIED');
  const t = await post(S.a, `/employees/${S.E4}/terminate`, { terminationDate: today, reason: 'Renuncia voluntaria' });
  assert.deepEqual([t.body.data.employee.employmentStatus, t.body.data.contract.status, t.body.data.cancelledShifts], ['terminated', 'terminated', 1]);
  assert.equal((await api('GET', `/employees/${S.E4}/history`, S.a)).body.data[0].eventType, 'termination');
  assert.equal(code(await post(S.a, `/employees/${S.E4}/terminate`, { terminationDate: today, reason: 'Otra vez' })), 'EMPLOYEE_TERMINATED');
  assert.equal(code(await contract({ employeeId: S.E4, startDate: today, baseSalary: 1600000 })), 'EMPLOYEE_TERMINATED');
});

test('turnos: cruces, duplicados, programación masiva, cambios y visibilidad', async () => {
  const D = addDays(today, 3), sched = (n, shift, date, extra = {}) => post(S.a, '/employee-shifts', { employeeId: S[n], shiftId: S.sh[shift], workDate: date, postAccessPointId: S.ap, ...extra });
  assert.ok(S.sh.DIA && S.sh.NOCHE && S.sh.ADMIN);                                                                 // vienen sembrados con el conjunto
  assert.equal((await sched('E1', 'DIA', D)).status, 201);
  assert.equal(code(await sched('E1', 'DIA', D)), 'DUPLICATE');
  assert.equal((await sched('E1', 'NOCHE', D)).status, 201);                                                       // 18:00 → 06:00 no choca con el día (06:00 → 18:00)
  assert.equal(code(await sched('E1', 'ADMIN', D)), 'SHIFT_OVERLAP');
  assert.equal((await sched('E1', 'NOCHE', addDays(D, -1))).status, 201);                                          // el nocturno de ayer termina cuando empieza el diurno de hoy
  assert.equal(code(await sched('E4', 'DIA', addDays(D, 1))), 'EMPLOYEE_NOT_ACTIVE');
  assert.equal((await post(S.e1, '/employee-shifts', { employeeId: S.E1, shiftId: S.sh.DIA, workDate: D })).status, 403);
  assert.equal((await api('GET', '/employee-shifts', S.e2)).body.meta.total, 0);                                   // E2 no ve los de E1
  assert.ok((await api('GET', '/employee-shifts', S.e1)).body.data.every((s) => s.employeeId === S.E1));

  const bulk = (await post(S.a, '/employee-shifts/bulk', { employeeIds: [S.E1, S.E2], shiftId: S.sh.ADMIN, dates: [D, addDays(D, 1), addDays(D, 2)] })).body.data;
  assert.equal(bulk.created, 5); assert.deepEqual(bulk.skipped.map((s) => [s.employeeId, s.workDate, s.reason]), [[S.E1, D, 'SHIFT_OVERLAP']]);

  const far = addDays(today, 10), orig = (await sched('E1', 'DIA', far)).body.data.id;
  const sw = await post(S.a, `/employee-shifts/${orig}/swap`, { replacedByEmployeeId: S.E2 });
  assert.deepEqual([sw.status, sw.body.data.employeeId, sw.body.data.status], [201, S.E2, 'scheduled']);
  assert.equal((await api('GET', `/employee-shifts/${orig}`, S.a)).body.data.status, 'swapped');
  assert.equal(code(await post(S.a, `/employee-shifts/${orig}/swap`, { replacedByEmployeeId: S.E2 })), 'NOT_SCHEDULED');
  const cov = (await api('GET', `/employee-shifts/coverage?from=${D}&to=${addDays(D, 2)}`, S.a)).body.data;
  assert.ok(cov.some((c) => c.date === D && c.post === 'Portería principal' && c.shift === 'DIA' && c.people === 1));
  assert.equal((await api('GET', `/employee-shifts/coverage?from=${D}&to=${D}`, S.e1)).status, 403);
});

test('asistencia: marcación contra el turno, tardanza, corrección y resumen', async () => {
  const startAt = new Date(Date.now() - 30 * 60_000), endAt = new Date(+startAt + 8 * 3600_000), sp = localParts(startAt, TZ), ep = localParts(endAt, TZ);
  const now = (await post(S.a, '/work-shifts', { code: 'NOW', name: 'Turno de prueba', startTime: sp.time, endTime: ep.time })).body.data;
  const ns = await post(S.a, '/employee-shifts', { employeeId: S.E1, shiftId: now.id, workDate: sp.date }); assert.equal(ns.status, 201);

  const ci = await post(S.e1, '/attendance/check-in');
  assert.equal(ci.status, 201); assert.equal(ci.body.data.status, 'late'); assert.ok(ci.body.data.lateMinutes >= 29 && ci.body.data.lateMinutes <= 31);   // tolerancia 10 min
  assert.equal(ci.body.data.employeeShiftId, ns.body.data.id);
  assert.equal((await api('GET', `/employee-shifts/${ns.body.data.id}`, S.a)).body.data.status, 'worked');
  assert.equal(code(await post(S.e1, '/attendance/check-in')), 'ALREADY_CHECKED_IN');
  assert.equal(code(await post(S.e2, '/attendance/check-in', { employeeId: S.E1 })), 'NOT_YOURSELF');
  const c2 = await post(S.e2, '/attendance/check-in');
  assert.deepEqual([c2.body.data.status, c2.body.data.notes, c2.body.data.lateMinutes], ['present', 'Sin turno programado', 0]);
  assert.equal((await post(S.res, '/attendance/check-in')).status, 403);

  const co = await post(S.e1, '/attendance/check-out'); assert.equal(co.status, 200); assert.equal(typeof co.body.data.workedMinutes, 'number');   // lo calcula la BD
  assert.equal(code(await post(S.e1, '/attendance/check-out')), 'NO_OPEN_CHECK_IN');
  await post(S.e2, '/attendance/check-out');
  S.att = ci.body.data.id;
  assert.equal((await api('PATCH', `/attendance/${S.att}`, { ...S.a, body: { checkOutAt: new Date(Date.now() - 3 * 3600_000).toISOString(), notes: 'Salida anterior a la entrada' } })).status, 422);
  const adj = await api('PATCH', `/attendance/${S.att}`, { ...S.a, body: { status: 'present', notes: 'Tardanza justificada por la administración' } });
  assert.equal(adj.body.data.status, 'present'); assert.ok(adj.body.data.approvedBy);
  assert.equal((await api('PATCH', `/attendance/${S.att}`, { ...S.e1, body: { status: 'late', notes: 'Intento del propio empleado' } })).status, 403);
  const mine = (await api('GET', '/attendance', S.e1)).body; assert.equal(mine.meta.total, 1); assert.equal(mine.data[0].employeeId, S.E1);
  const sum = (await api('GET', `/attendance/summary?from=${addDays(today, -1)}&to=${addDays(today, 1)}`, S.a)).body.data.find((r) => r.employee_code === 'EMP-1');
  assert.deepEqual([sum.days_present, sum.late_count], [1, 0]);
  assert.equal((await api('GET', `/attendance/summary?from=${today}&to=${today}`, S.e1)).status, 403);
});

test('licencias y vacaciones: causación, días hábiles, saldo, topes legales y compensación', async () => {
  const vac = (await api('GET', `/employees/${S.E1}/vacations`, S.a)).body.data;
  assert.equal(vac.periods.length, 2); assert.ok(vac.totalAvailable >= 15 && vac.totalAvailable <= 15.05);        // 15 días del 1.er año + lo causado del 2.º
  assert.equal((await api('GET', `/employees/${S.E1}/vacations`, S.e2)).status, 404);
  assert.equal((await api('GET', `/employees/${S.E1}/vacations`, S.e1)).status, 200);

  const mon = nextMonday(), fri = addDays(mon, 4), req = (who, b) => post(who, '/leave-requests', { leaveType: 'vacation', startDate: mon, endDate: fri, ...b });
  await post(S.a, '/employee-shifts', { employeeId: S.E1, shiftId: S.sh.ADMIN, workDate: mon });                  // un turno que la licencia debe cancelar
  const r = await req(S.e1); assert.equal(r.status, 201); assert.deepEqual([r.body.data.status, Number(r.body.data.daysCount)], ['pending', 5]);     // lunes a viernes = 5 hábiles
  S.leave = r.body.data.id;
  assert.equal((await post(S.e1, `/leave-requests/${S.leave}/approve`)).status, 403);
  assert.equal(code(await req(S.e1, { startDate: addDays(mon, 2), endDate: addDays(mon, 6) })), 'LEAVE_OVERLAP');
  assert.equal(code(await req(S.e1, { startDate: addDays(mon, 14), endDate: addDays(mon, 42) })), 'INSUFFICIENT_VACATION_DAYS');
  assert.equal(code(await req(S.e1, { startDate: addDays(today, -3), endDate: addDays(today, -1) })), 'IN_THE_PAST');
  assert.equal(code(await req(S.e1, { employeeId: S.E2 })), 'NOT_YOURSELF');
  const sunday = addDays(mon, 6); assert.equal((await req(S.e1, { startDate: sunday, endDate: sunday })).status, 422);   // un domingo no es día hábil

  assert.equal((await post(S.a, `/leave-requests/${S.leave}/approve`)).body.data.status, 'approved');
  const after = (await api('GET', `/employees/${S.E1}/vacations`, S.a)).body.data; assert.equal(after.totalTaken, 5);
  assert.equal((await api('GET', `/employee-shifts?employeeId=${S.E1}&from=${mon}&to=${mon}`, S.a)).body.data[0].status, 'cancelled');
  assert.equal(code(await post(S.a, '/employee-shifts', { employeeId: S.E1, shiftId: S.sh.DIA, workDate: addDays(mon, 1) })), 'ON_LEAVE');
  assert.ok((await q(`SELECT 1 FROM notifications WHERE entity_id = :l AND person_id = :p`, { l: S.leave, p: S.PE1 })).length >= 1);
  assert.equal((await post(S.e1, `/leave-requests/${S.leave}/cancel`)).body.data.status, 'cancelled');             // cancelada antes de empezar: devuelve los días
  assert.equal((await api('GET', `/employees/${S.E1}/vacations`, S.a)).body.data.totalTaken, 0);
  assert.equal((await api('GET', '/leave-requests', S.e2)).body.meta.total, 0);

  const sick = await post(S.a, '/leave-requests', { employeeId: S.E2, leaveType: 'sick_leave', startDate: today, endDate: addDays(today, 2), approve: true });
  assert.deepEqual([sick.body.data.status, Number(sick.body.data.daysCount)], ['approved', 3]);                    // incapacidad: días calendario
  const far = addDays(today, 200);
  assert.equal(code(await post(S.a, '/leave-requests', { employeeId: S.E2, leaveType: 'maternity', startDate: far, endDate: addDays(far, 129) })), 'LEAVE_TOO_LONG');   // 18 semanas = 126 días
  assert.equal(code(await post(S.a, '/leave-requests', { employeeId: S.E2, leaveType: 'bereavement', startDate: addDays(far, 200), endDate: addDays(far, 206) })), 'LEAVE_TOO_LONG');   // 7 días corridos siempre incluyen un domingo: 6 hábiles > 5

  assert.equal((await post(S.a, `/employees/${S.E1}/vacations/compensate`, { days: 7.5 })).body.data.periods[0].compensated, 7.5);
  assert.equal(code(await post(S.a, `/employees/${S.E1}/vacations/compensate`, { days: 1 })), 'COMPENSATION_LIMIT');   // solo hasta la mitad de cada periodo
  assert.equal(code(await req(S.e1, { startDate: addDays(mon, 14), endDate: addDays(mon, 22) })), 'INSUFFICIENT_VACATION_DAYS');   // lo compensado ya no se puede disfrutar
});

test('horas extra: valor de la hora, límites diario y semanal, aprobación', async () => {
  const ot = (who, b) => post(who, '/overtime', { workDate: '2026-03-10', overtimeType: 'day_overtime', hours: 2, ...b });
  const a = await ot(S.e1); assert.equal(a.status, 201);
  assert.deepEqual([a.body.data.hourlyRate, a.body.data.multiplier, Number(a.body.data.amount), a.body.data.status], ['9090.91', '1.25', 22727, 'pending']);   // 2.000.000 / 220 × 1,25 × 2 h
  assert.equal(code(await ot(S.e1, { hours: 1 })), 'OVERTIME_LIMIT');                                              // máximo 2 horas extra al día
  const sur = await ot(S.e1, { workDate: '2026-03-11', overtimeType: 'night_surcharge', hours: 4 });               // recargo: no cuenta para el tope de horas extra
  assert.equal(Number(sur.body.data.amount), 12727);
  assert.equal((await post(S.e1, `/overtime/${a.body.data.id}/approve`)).status, 403);
  await post(S.a, `/overtime/${a.body.data.id}/approve`); await post(S.a, `/overtime/${sur.body.data.id}/approve`);
  const rej = await ot(S.e1, { workDate: '2026-03-12', hours: 1 });
  assert.equal((await post(S.a, `/overtime/${rej.body.data.id}/reject`, { reason: 'No estaba autorizada' })).body.data.status, 'rejected');
  assert.equal(code(await post(S.e1, `/overtime/${a.body.data.id}/cancel`)), 'HR_ONLY');
  assert.equal((await api('GET', '/overtime', S.e2)).body.meta.total, 0);

  for (let d = 5; d <= 10; d++) assert.equal((await ot(S.e2, { workDate: `2026-01-${String(d).padStart(2, '0')}` })).status, 201);   // 6 días × 2 h = 12 h en la semana
  assert.equal(code(await ot(S.e2, { workDate: '2026-01-11' })), 'OVERTIME_LIMIT');                                // la semana (lun-dom) ya tiene 12 h
  assert.equal(code(await post(S.a, '/overtime', { employeeId: S.E5, workDate: '2026-03-10', overtimeType: 'day_overtime', hours: 1 })), 'INTEGRAL_NO_OVERTIME');
  assert.equal(code(await post(S.a, '/overtime', { employeeId: S.E3, workDate: '2026-03-10', overtimeType: 'day_overtime', hours: 1 })), 'NO_ACTIVE_CONTRACT');
  S.ot = [a.body.data.id, sur.body.data.id];
});

test('job de ausencias: un turno pasado sin marcación queda como ausencia', async () => {
  const P = addDays(today, -5);
  const s = (await post(S.a, '/employee-shifts', { employeeId: S.E1, shiftId: S.sh.DIA, workDate: P })).body.data.id;
  await require('../src/jobs/markAbsences.job').run();
  assert.equal((await api('GET', `/employee-shifts/${s}`, S.a)).body.data.status, 'absent');
  const att = await q(`SELECT status FROM attendance_records WHERE employee_shift_id = :s`, { s });
  assert.deepEqual(att.map((x) => x.status), ['absent']);
  await require('../src/jobs/markAbsences.job').run();                                                              // idempotente
  assert.equal((await q(`SELECT 1 FROM attendance_records WHERE employee_shift_id = :s`, { s })).length, 1);
});

test('nómina: validaciones, liquidación exacta, ajustes manuales, aprobación con desprendibles, pago y gasto', async () => {
  const per = (b) => post(S.a, '/payroll-periods', { periodType: 'monthly', periodStart: '2026-03-01', periodEnd: '2026-03-31', ...b });
  assert.equal(code(await per({ periodStart: '2026-03-05' })), 'BAD_PERIOD');
  assert.equal(code(await per({ periodType: 'biweekly', periodStart: '2026-03-10', periodEnd: '2026-03-25' })), 'BAD_PERIOD');
  assert.equal((await post(S.acc, '/payroll-periods', { periodType: 'monthly', periodStart: '2026-03-01', periodEnd: '2026-03-31' })).status, 403);
  assert.equal((await api('GET', '/payroll-periods', S.e1)).status, 403);
  const p = await per({}); assert.equal(p.status, 201); S.period = p.body.data.id;
  assert.equal(code(await per({})), 'PERIOD_OVERLAP');
  const other = await post(S.other, '/payroll-periods', { periodType: 'monthly', periodStart: '2026-03-01', periodEnd: '2026-03-31' });
  assert.equal(code(await post(S.other, `/payroll-periods/${other.body.data.id}/calculate`)), 'PAYROLL_PARAMS_MISSING');   // sin parámetros del año no se liquida

  const calc = await post(S.a, `/payroll-periods/${S.period}/calculate`);
  assert.equal(calc.status, 200); const byCode = (r) => Object.fromEntries(r.body.data.entries.map((e) => [e.employeeCode, e]));
  let sm = byCode(calc); assert.deepEqual(Object.keys(sm).sort(), ['EMP-1', 'EMP-4', 'EMP-5']);                    // solo quienes tenían contrato en marzo
  const detail = async (c) => (await api('GET', `/payroll-periods/${S.period}/entries/${sm[c].id}`, S.a)).body.data;
  const it = (d, c) => Number(d.payrollEntryItems.find((i) => i.conceptCode === c)?.amount || 0);

  const e1 = await detail('EMP-1');                                                                                // salario 2.000.000 + 35.454 de extras + 200.000 de transporte
  assert.deepEqual([it(e1, 'SALARY'), it(e1, 'OVERTIME'), it(e1, 'TRANSPORT'), it(e1, 'HEALTH_EE'), it(e1, 'PENSION_EE')], [2000000, 35454, 200000, 81418, 81418]);
  assert.deepEqual([Number(e1.earningsTotal), Number(e1.deductionsTotal), Number(e1.netPay), Number(e1.daysWorked)], [2235454, 162836, 2072618, 30]);
  assert.deepEqual([it(e1, 'HEALTH_ER'), it(e1, 'PENSION_ER'), it(e1, 'ARL')], [173014, 244254, 10625]);
  const e5 = await detail('EMP-5'); assert.deepEqual([Number(e5.earningsTotal), Number(e5.netPay), it(e5, 'SOLIDARITY'), it(e5, 'CESANTIAS')], [20000000, 18740000, 140000, 0]);   // integral
  const e4 = await detail('EMP-4'); assert.deepEqual([Number(e4.earningsTotal), Number(e4.netPay)], [1800000, 1672000]);
  assert.equal(calc.body.data.totals.netPay, 2072618 + 18740000 + 1672000);
  assert.equal(calc.body.data.totals.employerCost, calc.body.data.totals.earnings + calc.body.data.totals.employerContributions + calc.body.data.totals.provisions);
  assert.equal((await q(`SELECT count(*)::int AS n FROM overtime_records WHERE payroll_period_id = :p`, { p: S.period }))[0].n, 2);   // solo las aprobadas
  assert.equal(code(await post(S.a, `/overtime/${S.ot[0]}/cancel`)), 'IN_PAYROLL');                               // ya incluidas: no se tocan

  const add = (body) => post(S.a, `/payroll-periods/${S.period}/entries/${sm['EMP-1'].id}/items`, body);
  assert.equal((await post(S.e1, `/payroll-periods/${S.period}/entries/${sm['EMP-1'].id}/items`, { itemType: 'earning', name: 'Bono', amount: 1 })).status, 403);
  await add({ itemType: 'earning', name: 'Bonificación por desempeño', amount: 100000 });
  const ded = await add({ itemType: 'deduction', name: 'Libranza autorizada por el trabajador', amount: 50000 });
  assert.equal(Number(ded.body.data.netPay), 2072618 + 100000 - 50000);
  sm = byCode(await post(S.a, `/payroll-periods/${S.period}/calculate`));                                          // recalcular conserva los ajustes manuales
  const again = await detail('EMP-1'); assert.equal(Number(again.netPay), 2122618);
  assert.deepEqual(again.payrollEntryItems.filter((i) => i.conceptCode.startsWith('MANUAL_')).map((i) => i.conceptCode), ['MANUAL_1', 'MANUAL_2']);
  const rm = await api('DELETE', `/payroll-periods/${S.period}/entries/${sm['EMP-1'].id}/items/${again.payrollEntryItems.find((i) => i.conceptCode === 'MANUAL_2').id}`, S.a);
  assert.equal(Number(rm.body.data.netPay), 2172618);

  assert.equal((await post(S.acc, `/payroll-periods/${S.period}/approve`)).status, 403);                           // contabilidad ve, no aprueba
  const ap = await post(S.a, `/payroll-periods/${S.period}/approve`); assert.equal(ap.body.data.period.status, 'approved');
  assert.equal(code(await post(S.a, `/payroll-periods/${S.period}/calculate`)), 'NOT_CALCULABLE');
  assert.equal(code(await post(S.a, `/payroll-periods/${S.period}/entries/${sm['EMP-1'].id}/items`, { itemType: 'earning', name: 'Tarde', amount: 1 })), 'NOT_EDITABLE');
  const slips = (await api('GET', '/payslips/mine', S.e1)).body.data; assert.equal(slips.length, 1); assert.match(slips[0].payslipNumber, /^CP-\d{6}$/);
  const view = (await api('GET', `/payslips/${slips[0].id}`, S.e1)).body.data;
  assert.equal(view.netPay, '2172618.00'); assert.ok(view.items.every((i) => ['earning', 'deduction'].includes(i.itemType)));   // el empleado no ve el costo patronal
  assert.equal((await api('GET', `/payslips/${slips[0].id}`, S.e2)).status, 404);
  assert.equal((await api('GET', `/payslips/${slips[0].id}`, S.acc)).status, 200);
  assert.equal((await api('GET', '/payslips/mine', S.a)).body.data.length, 0);                                      // el administrador no es empleado

  assert.equal((await post(S.a, `/payroll-periods/${S.period}/reopen`)).body.data.period.status, 'calculated');
  assert.equal((await api('GET', '/payslips/mine', S.e1)).body.data.length, 0);                                     // al reabrir se anulan los desprendibles
  await post(S.a, `/payroll-periods/${S.period}/approve`);
  const pay = await post(S.a, `/payroll-periods/${S.period}/pay`, { paymentMethod: 'bank_transfer' });
  assert.equal(pay.body.data.period.status, 'paid'); assert.ok(pay.body.data.entries.every((e) => e.status === 'paid'));
  assert.equal(code(await post(S.a, `/payroll-periods/${S.period}/reopen`)), 'NOT_REOPENABLE');
  const ex = await post(S.a, `/payroll-periods/${S.period}/expense`);
  assert.equal(ex.status, 201); assert.equal(ex.body.data.expense.subtotal, '22584618.00');                        // 22.484.618 + 100.000 de bonificación
  assert.match(ex.body.data.expense.expenseNumber, /^GA-\d{6}$/);
  assert.equal(code(await post(S.a, `/payroll-periods/${S.period}/expense`)), 'HAS_EXPENSE');
  const d = await per({ periodStart: '2026-04-01', periodEnd: '2026-04-30' });
  assert.equal((await api('DELETE', `/payroll-periods/${d.body.data.id}`, S.a)).status, 204);
  assert.equal(code(await api('DELETE', `/payroll-periods/${S.period}`, S.a)), 'NOT_DRAFT');
});

test('tareas del personal y novedades laborales', async () => {
  const task = await post(S.a, '/employee-tasks', { employeeId: S.E1, title: 'Ronda perimetral', dueAt: new Date(Date.now() + 86400_000).toISOString() });
  assert.equal(task.status, 201); const id = task.body.data.id;
  assert.ok((await q(`SELECT 1 FROM notifications WHERE entity_id = :t AND person_id = :p`, { t: id, p: S.PE1 })).length >= 1);
  assert.equal((await api('GET', '/employee-tasks', S.e1)).body.meta.total, 1); assert.equal((await api('GET', '/employee-tasks', S.e2)).body.meta.total, 0);
  assert.equal(code(await api('PATCH', `/employee-tasks/${id}`, { ...S.e1, body: { title: 'Cambiado' } })), 'STATUS_ONLY');
  const done = await api('PATCH', `/employee-tasks/${id}`, { ...S.e1, body: { status: 'completed' } }); assert.ok(done.body.data.completedAt);
  assert.equal(code(await api('PATCH', `/employee-tasks/${id}`, { ...S.e1, body: { status: 'in_progress' } })), 'NOT_OPEN');
  await post(S.a, '/employee-tasks', { employeeId: S.E1, title: 'Revisión atrasada', dueAt: new Date(Date.now() - 86400_000).toISOString() });
  assert.equal((await api('GET', '/employee-tasks?overdue=true', S.a)).body.meta.total, 1);

  assert.equal((await post(S.a, '/employee-novelties', { employeeId: S.E1, noveltyType: 'commendation', noveltyDate: today, description: 'Excelente atención a residentes', affectsPayroll: false })).status, 201);
  assert.equal((await api('GET', `/employee-novelties?employeeId=${S.E1}`, S.a)).body.meta.total, 1);
  assert.equal((await api('GET', '/employee-novelties', S.e1)).status, 403);
});

test('alertas e indicadores de RR. HH.', async () => {
  const al = (await api('GET', '/hr/alerts?days=60', S.a)).body.data;
  assert.ok(al.activeWithoutContract.some((e) => e.employee_code === 'EMP-3'));
  assert.ok(al.trialPeriodsEnding.some((t) => t.contract_id === S.c6));
  assert.ok(al.onLeaveToday.some((l) => l.employee_code === 'EMP-2' && l.leave_type === 'sick_leave'));
  assert.ok(al.missingSocialSecurity.some((e) => e.employee_code === 'EMP-1' && e.no_eps));
  assert.ok(Array.isArray(al.contractsExpiring));
  assert.equal((await api('GET', '/hr/alerts', S.e1)).status, 403);

  const st = (await api('GET', '/hr/stats?from=2026-03-01&to=2026-03-31', S.acc)).body.data;
  assert.ok(st.headcount.byStatus.some((s) => s.status === 'terminated' && s.n === 1));
  assert.ok(st.salaries.activeContracts >= 4 && Number(st.salaries.averageSalary) > 0);
  assert.equal(st.overtime.hours, '6.00');                                                                          // solo las aprobadas de marzo: 2 h + 4 h
  assert.equal((await api('GET', '/hr/stats', S.e1)).status, 403);
});

test('aislamiento: otro conjunto no ve personal, contratos, nómina ni desprendibles', async () => {
  assert.equal(code(await api('GET', '/employees', { token: S.other.token, complex: S.cx })), 'NO_MEMBERSHIP');
  assert.equal((await api('GET', '/employees', S.other)).body.meta.total, 0);
  assert.equal((await api('GET', `/employment-contracts/${S.c1}`, S.other)).status, 404);
  assert.equal((await api('GET', `/payroll-periods/${S.period}`, S.other)).status, 404);
  assert.equal((await api('GET', '/employee-shifts', S.other)).body.meta.total, 0);
  assert.equal((await api('GET', `/employees/${S.E1}/profile`, S.other)).status, 404);
});
