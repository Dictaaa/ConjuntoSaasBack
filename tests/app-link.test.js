'use strict';
/** Enlaces del front en correos (puro: no usa la base de datos). */
const test = require('node:test');
const assert = require('node:assert/strict');
const env = require('../src/config/env');
const { appLink } = require('../src/core/appLink');

test('arma rutas con # (el front usa hash routing) y codifica la consulta', () => {
  const prev = env.APP_URL;
  try {
    env.APP_URL = 'https://habirah.com/';
    assert.equal(appLink('/reset-password', { token: 'a b', invite: 1 }), 'https://habirah.com/#/reset-password?token=a+b&invite=1');
    assert.equal(appLink('login'), 'https://habirah.com/#/login');
    env.APP_URL = 'https://dictaaa.github.io/ConjuntoSaasFront';
    assert.equal(appLink('/login'), 'https://dictaaa.github.io/ConjuntoSaasFront/#/login');
  } finally {
    env.APP_URL = prev;
  }
});
