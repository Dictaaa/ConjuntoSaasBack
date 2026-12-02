'use strict';
const { sequelize } = require('../config/database');

/**
 * Ejecuta fn dentro de UNA transacción con el contexto de sesión que usa PostgreSQL
 * (RLS + triggers de auditoría). set_config(..., true) = válido solo para esta transacción,
 * por lo que es seguro con pool de conexiones.
 */
async function runInTenant(ctx, fn) {
  return sequelize.transaction(async (t) => {
    await sequelize.query(
      `SELECT set_config('app.current_user_id', :userId, true),
              set_config('app.current_company_id', :companyId, true),
              set_config('app.current_complex_id', :complexId, true),
              set_config('app.client_ip', :ip, true)`,
      { replacements: { userId: ctx.userId || '', companyId: ctx.companyId || '', complexId: ctx.complexId || '', ip: ctx.ip || '' } },
    );
    return fn(t);
  });
}
module.exports = { runInTenant };
