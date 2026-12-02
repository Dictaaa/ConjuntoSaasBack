'use strict';
const { sequelize } = require('../models');
/** Consecutivo seguro ante concurrencia (usa app.next_number de la BD). nextNumber(ctx, 'work_order') -> 'OT-000012' */
const nextNumber = async (ctx, key) => (await sequelize.query(`SELECT app.next_number(:c, :k) AS n`, { replacements: { c: ctx.complexId, k: key } }))[0][0].n;
module.exports = { nextNumber };
