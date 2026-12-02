'use strict';
/** npm run admin:create -- correo@dominio.com "Contraseña" "Nombre" */
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { adminExec, adminSequelize } = require('../src/config/database');

(async () => {
  const [email, password, firstName = 'Admin'] = process.argv.slice(2);
  if (!email || !password || password.length < 10) { console.error('Uso: npm run admin:create -- correo "contraseña(>=10)" "Nombre"'); process.exit(1); }
  const hash = await bcrypt.hash(password, Number(process.env.BCRYPT_ROUNDS || 12));
  const rows = await adminExec(
    `INSERT INTO users (email, password_hash, first_name, status, is_platform_admin, email_verified_at)
     VALUES (:email, :hash, :firstName, 'active', true, now()) RETURNING id`, { email, hash, firstName });
  console.log('Superadmin creado:', rows[0].id);
  await adminSequelize.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
