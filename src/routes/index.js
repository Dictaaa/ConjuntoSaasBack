'use strict';
const express = require('express');
const authenticate = require('../middlewares/authenticate');
const tenant = require('../middlewares/tenant');
const requireFeature = require('../middlewares/requireFeature');

const api = express.Router();

// Públicas / de cuenta
api.use('/auth', require('../modules/auth/auth.routes'));
api.use('/public', require('../modules/public/public.routes'));   // página comercial: planes y precios

// Consola de la plataforma (superadministrador): de todas las empresas, sin conjunto activo
api.use('/platform', authenticate, require('../modules/platform/platformOnly'), require('../modules/platform/platform.routes'));

// Todo lo demás es de un conjunto: JWT + X-Complex-Id + membresía + RLS
const scoped = express.Router();
scoped.use(authenticate, tenant);
scoped.use('/context', require('../modules/auth/context.routes'));   // permisos + plan del conjunto activo (para el front)
scoped.use('/me', require('../modules/me/me.routes'));
scoped.use('/assistant', require('../modules/assistant/assistant.routes'));   // asistente virtual (Gemini + bot de reglas)                // lo del usuario: sus viviendas
scoped.use('/dashboard', require('../modules/dashboard/dashboard.routes'));   // inicio de la administración y del portal
scoped.use('/permissions', require('../modules/users/permissions.routes'));   // catálogo para armar roles
scoped.use('/roles', require('../modules/users/roles.routes'));
scoped.use('/memberships', require('../modules/users/memberships.routes'));   // usuarios del conjunto
scoped.use('/units', require('../modules/properties/units.routes'));
scoped.use('/floors', require('../modules/properties/floors.routes'));
scoped.use('/map', requireFeature('map_builder'), require('../modules/map/map.routes'));   // planos interactivos del conjunto
scoped.use('/buildings', require('../modules/properties/buildings.routes'));
scoped.use('/persons', require('../modules/people/persons.routes'));
scoped.use('/invoices', require('../modules/finance/invoices.routes'));
scoped.use('/payments', require('../modules/finance/payments.routes'));
scoped.use('/finance', require('../modules/finance/statements.routes'));
scoped.use('/fee-concepts', require('../modules/finance/feeConcepts.routes'));
scoped.use('/fee-schedules', require('../modules/finance/feeSchedules.routes'));
scoped.use('/billing-settings', require('../modules/finance/billingSettings.routes'));
scoped.use('/usury-rates', require('../modules/finance/usuryRates.routes'));
scoped.use('/interest', require('../modules/finance/interest.routes'));
scoped.use('/expenses', require('../modules/finance/expenses.routes'));          // cuentas por pagar y comprobantes de egreso
scoped.use('/expense-categories', require('../modules/finance/expenseCategories.routes'));
scoped.use('/bank-accounts', require('../modules/finance/bankAccounts.routes'));
scoped.use('/files', require('../modules/documents/files.routes'));                 // subida de archivos (cuerpo binario)
scoped.use('/documents', require('../modules/documents/documents.routes'));
scoped.use('/document-categories', require('../modules/documents/documentCategories.routes'));
scoped.use('/access-points', require('../modules/access/accessPoints.routes'));
scoped.use('/visitors', require('../modules/access/visitors.routes'));
scoped.use('/visits', require('../modules/access/visits.routes'));
scoped.use('/access-events', require('../modules/access/accessEvents.routes'));
scoped.use('/access-alerts', require('../modules/access/accessAlerts.routes'));
scoped.use('/common-areas', require('../modules/commonAreas/commonAreas.routes'));
scoped.use('/reservations', require('../modules/commonAreas/reservations.routes'));
scoped.use('/announcements', require('../modules/communications/announcements.routes'));
scoped.use('/notifications', require('../modules/communications/notifications.routes'));
scoped.use('/notification-templates', require('../modules/communications/templates.routes'));
scoped.use('/pqrs/categories', require('../modules/pqrs/pqrsCategories.routes'));   // antes de /pqrs para que no lo capture /:id
scoped.use('/pqrs', require('../modules/pqrs/pqrs.routes'));
scoped.use('/surveys', require('../modules/pqrs/surveys.routes'));
scoped.use('/providers', require('../modules/providers/providers.routes'));
scoped.use('/job-positions', require('../modules/hr/jobPositions.routes'));
scoped.use('/employees', require('../modules/hr/employeeProfile.routes'));   // antes del CRUD: /me, /:id/profile, /:id/terminate...
scoped.use('/employees', require('../modules/hr/employees.routes'));
scoped.use('/employment-contracts', require('../modules/hr/contracts.routes'));
scoped.use('/work-shifts', require('../modules/hr/workShifts.routes'));
scoped.use('/employee-shifts', require('../modules/hr/shifts.routes'));
scoped.use('/attendance', require('../modules/hr/attendance.routes'));
scoped.use('/leave-requests', require('../modules/hr/leaves.routes'));
scoped.use('/overtime', require('../modules/hr/overtime.routes'));
scoped.use('/employee-tasks', require('../modules/hr/employeeTasks.routes'));
scoped.use('/employee-novelties', require('../modules/hr/novelties.routes'));
scoped.use('/payroll-periods', requireFeature('payroll'), require('../modules/hr/payroll.routes').periods);
scoped.use('/payslips', requireFeature('payroll'), require('../modules/hr/payroll.routes').slips);
scoped.use('/hr', require('../modules/hr/hrStats.routes'));
scoped.use('/maintenance-categories', require('../modules/maintenance/categories.routes'));
scoped.use('/assets', require('../modules/maintenance/assets.routes'));
scoped.use('/maintenance-plans', require('../modules/maintenance/plans.routes'));
scoped.use('/maintenance-requests', require('../modules/maintenance/requests.routes'));
scoped.use('/work-orders', require('../modules/maintenance/workOrders.routes'));
scoped.use('/maintenance', require('../modules/maintenance/stats.routes'));
scoped.use('/governing-body', requireFeature('assemblies'), require('../modules/assemblies/governingBody.routes'));
scoped.use('/assembly-decisions', requireFeature('assemblies'), require('../modules/assemblies/decisions.routes'));
scoped.use('/votings', requireFeature('assemblies'), require('../modules/assemblies/votings.routes'));
scoped.use('/assemblies', requireFeature('assemblies'), require('../modules/assemblies/assemblies.routes'));
api.use('/', scoped);

module.exports = api;
