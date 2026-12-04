'use strict';
/** Bot de reglas del asistente (puro: no usa la base de datos ni la IA). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { answer } = require('../src/modules/assistant/rules');
const { TOPICS } = require('../src/modules/assistant/knowledge');

const resident = { isPlatformAdmin: false, permissions: new Set(['invoices.view', 'reservations.view', 'visitors.view', 'pqrs.view', 'announcements.view']) };
const nobody = { isPlatformAdmin: false, permissions: new Set() };

test('encuentra el tema por palabras clave, sin tildes ni mayúsculas, y lo muestra en pantalla', () => {
  const r = answer('¿Cómo RESERVO el salón social?', 'portal', resident);
  assert.equal(r.guide.route, '/portal/reservas');
  assert.equal(r.guide.target, 'nav:/portal/reservas');

  assert.equal(answer('quiero ver mi saldo', 'portal', resident).guide.route, '/portal/pagos');
  assert.equal(answer('tengo una queja por ruido', 'portal', resident).guide.route, '/portal/pqrs');
});

test('no muestra temas sin permiso', () => {
  const r = answer('quiero ver mi saldo', 'portal', nobody);
  assert.notEqual(r.guide?.route, '/portal/pagos');
});

test('saludo, agradecimiento y pregunta desconocida', () => {
  assert.match(answer('hola', 'portal', resident).reply, /asistente de Habirah/);
  assert.match(answer('gracias', 'portal', resident).reply, /gusto/);
  const unknown = answer('xyzzy qwerty', 'portal', resident);
  assert.equal(unknown.guide, null);
  assert.equal(unknown.startTour, true);
  assert.ok(unknown.suggestions.length > 0);
});

test('la guía completa se ofrece desde cualquier área', () => {
  for (const area of ['admin', 'portal', 'gate']) assert.equal(answer('¿cómo funciona la app?', area, resident).startTour, true);
});

test('los temas son coherentes: ids únicos y rutas dentro de su área', () => {
  const ids = TOPICS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const t of TOPICS) {
    if (t.route) assert.ok(t.areas.some((a) => t.route.startsWith(`/${a}`)), `${t.id}: ruta ${t.route}`);
    if (t.target?.startsWith('nav:')) assert.equal(t.target, `nav:${t.route}`, t.id);
  }
});

test('ofrece el tutorial "Hazlo conmigo" del tema (mismo id que el Centro de ayuda del front)', () => {
  const admin = { isPlatformAdmin: false, permissions: new Set(['invoices.view']) };
  assert.equal(answer('¿cómo genero la facturación del mes?', 'admin', admin).guide.task, 'facturar');
  assert.equal(answer('quiero autorizar una visita', 'portal', resident).guide.task, 'autorizar-visita');
  assert.equal(answer('¿por dónde empiezo?', 'admin', admin).guide.route, '/admin/ayuda');
  // Los ids de tutorial no se repiten entre temas de la misma área.
  for (const area of ['admin', 'portal']) {
    const ids = TOPICS.filter((t) => t.task && t.areas.includes(area)).map((t) => t.task);
    assert.equal(new Set(ids).size, ids.length, area);
  }
});
