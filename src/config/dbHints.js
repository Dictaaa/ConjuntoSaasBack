'use strict';
/** Traduce los errores típicos de conexión/permisos a una pista accionable (muy útil con Supabase). */
const RULES = [
  [/Tenant or user not found/i, 'El usuario del pooler de Supabase debe llevar el sufijo del proyecto: usuario.REFERENCIA (p. ej. saas_app.hsnntnnafigfnfxkwbyl). Revisa DATABASE_URL y DATABASE_ADMIN_URL.'],
  [/password authentication failed/i, 'Contraseña incorrecta para ese usuario. Si tiene símbolos (@ # / : ? %) debe ir codificada en la URL (por ejemplo @ → %40, # → %23).'],
  [/SSL|self[- ]signed|no pg_hba\.conf entry|encryption/i, 'El servidor exige conexión cifrada: agrega DB_SSL=true en el archivo .env.'],
  [/ENOTFOUND|EAI_AGAIN/i, 'No se encuentra el servidor: revisa el host de la URL y tu conexión a internet.'],
  [/ECONNREFUSED/i, 'Conexión rechazada: revisa el host y el puerto de la URL (pooler de Supabase: 6543 o 5432).'],
  [/ETIMEDOUT|timeout/i, 'Se agotó el tiempo de espera: puede ser un firewall o VPN. Prueba con otra red.'],
  [/relation "?[a-z_.]+"? does not exist/i, 'Faltan las tablas: ejecuta  npm run db:init  y luego  npm run db:roles.'],
  [/permission denied/i, 'El rol de la API no tiene permisos: ejecuta  npm run db:roles.'],
  [/role "?[^" ]+"? does not exist/i, 'Ese rol no existe todavía: ejecuta  npm run db:roles.'],
];
function explainDbError(err) {
  const msg = [err && err.message, err && err.original && err.original.message, err && err.parent && err.parent.message, err && err.code].filter(Boolean).join(' ');
  const hit = RULES.find(([re]) => re.test(msg));
  return hit ? hit[1] : null;
}
module.exports = { explainDbError };
