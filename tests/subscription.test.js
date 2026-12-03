'use strict';
/** Regla de vigencia de la suscripción (pura: no usa la base de datos). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { liveness, serviceEnd, liveSql, GRACE_DAYS } = require('../src/core/subscription');

const now = new Date('2026-12-10T12:00:00Z');
const L = (s) => liveness(s, now);

test('pagada: vigente, en gracia y vencida tras los días de gracia', () => {
  assert.equal(GRACE_DAYS, 5);
  assert.deepEqual(L({ status: 'active', currentPeriodEnd: '2026-12-20T00:00:00Z' }), { isLive: true, serviceEndsAt: '2026-12-25T00:00:00.000Z', inGrace: false, daysLeft: 15 });
  assert.deepEqual(L({ status: 'past_due', currentPeriodEnd: '2026-12-08T00:00:00Z' }), { isLive: true, serviceEndsAt: '2026-12-13T00:00:00.000Z', inGrace: true, daysLeft: 3 });
  assert.equal(L({ status: 'active', currentPeriodEnd: '2026-12-04T00:00:00Z' }).isLive, false);
});

test('la prueba y la cancelación al fin del periodo no tienen gracia', () => {
  assert.equal(L({ status: 'trialing', trialEndsAt: '2026-12-09T00:00:00Z' }).isLive, false);
  assert.equal(L({ status: 'trialing', trialEndsAt: '2026-12-11T00:00:00Z' }).daysLeft, 1);
  assert.equal(L({ status: 'active', currentPeriodEnd: '2026-12-09T00:00:00Z', cancelAtPeriodEnd: true }).isLive, false);
});

test('estados sin servicio, sin fecha y filas en snake_case', () => {
  assert.equal(L({ status: 'suspended', currentPeriodEnd: '2026-12-30T00:00:00Z' }).isLive, false);
  assert.equal(L(null).isLive, false);
  assert.deepEqual(L({ status: 'active' }), { isLive: true, serviceEndsAt: null, inGrace: false, daysLeft: null });
  assert.equal(serviceEnd({ status: 'active', current_period_end: '2026-12-01T00:00:00Z', cancel_at_period_end: false }).toISOString(), '2026-12-06T00:00:00.000Z');
  assert.match(liveSql('x'), /x\.current_period_end \+ interval '5 days'/);
});
