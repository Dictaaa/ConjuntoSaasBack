'use strict';
const bcrypt = require('bcryptjs');
const { adminExec, adminQuery } = require('../src/config/database');
const PASS = 'Password123';

function client(base) {
  const api = async (method, path, { token, complex, body } = {}) => {
    const res = await fetch(base + '/api/v1' + path, { method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(complex ? { 'x-complex-id': complex } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const login = async (email) => (await api('POST', '/auth/login', { body: { email, password: PASS } })).body.data.accessToken;
  return { api, login };
}
async function mkUser(email, roleCode, complexId, companyId, personId = null) {
  const hash = await bcrypt.hash(PASS, 4);
  const [u] = await adminExec(`INSERT INTO users (email, password_hash, first_name, status) VALUES (:email, :hash, 'Test', 'active') RETURNING id`, { email, hash });
  const [role] = await adminQuery(`SELECT id FROM roles WHERE code = :roleCode AND is_system`, { roleCode });
  await adminExec(`INSERT INTO memberships (user_id, role_id, complex_id, person_id) VALUES (:uid, :rid, :complexId, :personId)`, { uid: u.id, rid: role.id, complexId, personId });
  return u.id;
}
module.exports = { client, mkUser, PASS };
