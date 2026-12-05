'use strict';
/** Plantilla de correo (pura: no envía nada ni usa la base de datos). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { renderHtml } = require('../src/integrations/messaging/email.service');

test('el correo lleva el botón con el enlace y escapa el texto', () => {
  const html = renderHtml({
    subject: 'Invitación',
    text: 'Hola <script>x</script>:\n\nSegundo párrafo',
    action: { label: 'Crear mi contraseña', url: 'https://habirah.com/#/reset-password?token=a&invite=1' },
  });
  assert.match(html, /href="https:\/\/habirah\.com\/#\/reset-password\?token=a&amp;invite=1"/);
  assert.match(html, />Crear mi contraseña</);
  assert.ok(!html.includes('<script>'));
  assert.equal((html.match(/<p style="margin:0 0 16px">/g) || []).length, 2);
});

test('no acepta enlaces que no sean http(s) en el botón', () => {
  const html = renderHtml({ subject: 'x', text: 'y', action: { label: 'Abrir', url: 'javascript:alert(1)' } });
  assert.match(html, /href="#"/);
});
