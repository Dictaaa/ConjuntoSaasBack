'use strict';
const crypto = require('crypto');
const env = require('../config/env');

const key = Buffer.from(env.DATA_ENC_KEY, 'base64');
if (key.length !== 32) { console.error('DATA_ENC_KEY debe ser 32 bytes en base64'); process.exit(1); }

/** AES-256-GCM para secretos en reposo (p. ej. users.mfa_secret). Formato: iv.tag.cipher (base64). */
function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
function decrypt(payload) {
  const [iv, tag, enc] = payload.split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const randomToken = (bytes = 48) => crypto.randomBytes(bytes).toString('base64url');

module.exports = { encrypt, decrypt, sha256, randomToken };
