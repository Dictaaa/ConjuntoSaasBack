'use strict';
const { Employee } = require('../models');
/** El empleado (activo) ligado a la persona de la sesión. Null si quien consulta no es empleado. */
const employeeOf = (ctx) => (ctx.personId ? Employee.findOne({ where: { complexId: ctx.complexId, personId: ctx.personId } }) : Promise.resolve(null));
/** Administración de RR. HH. (contratos, nómina, aprobaciones). */
const isHr = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has('employees.update');
module.exports = { employeeOf, isHr };
