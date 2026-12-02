'use strict';
const express = require('express');
const { z } = require('zod');
const { QueryTypes } = require('sequelize');
const contracts = require('./contracts.service');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok } = require('../../core/http');
const { localParts, addDays } = require('../../core/tz');
const { sequelize } = require('../../models');

const sel = (sql, r) => sequelize.query(sql, { replacements: r, type: QueryTypes.SELECT });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const r = express.Router();

/** Qué requiere atención hoy: contratos por vencer (con plazo de preaviso), pruebas, empleados sin contrato o sin seguridad social. */
r.get('/alerts', authorize('employees.update'), validate({ query: z.object({ days: z.coerce.number().int().min(1).max(365).default(60) }) }), route(async (req) => {
  const today = localParts(new Date(), req.ctx.timezone || 'America/Bogota').date, limit = addDays(today, req.query.days), rep = { c: req.ctx.complexId, today, limit };
  const [trial, noContract, leaveToday, missing] = await Promise.all([
    sel(`SELECT c.id AS contract_id, p.full_name, c.trial_period_end::text AS trial_period_end FROM employment_contracts c JOIN employees e ON e.id = c.employee_id JOIN persons p ON p.id = e.person_id
          WHERE c.complex_id = :c AND c.status = 'active' AND c.deleted_at IS NULL AND c.trial_period_end BETWEEN :today AND :limit ORDER BY c.trial_period_end`, rep),
    sel(`SELECT e.id, e.employee_code, p.full_name FROM employees e JOIN persons p ON p.id = e.person_id WHERE e.complex_id = :c AND e.deleted_at IS NULL AND e.employment_status = 'active'
          AND NOT EXISTS (SELECT 1 FROM employment_contracts c WHERE c.employee_id = e.id AND c.status = 'active' AND c.deleted_at IS NULL) ORDER BY p.full_name`, rep),
    sel(`SELECT e.id, e.employee_code, p.full_name, l.leave_type, l.start_date::text AS start_date, l.end_date::text AS end_date FROM leave_requests l JOIN employees e ON e.id = l.employee_id JOIN persons p ON p.id = e.person_id
          WHERE l.complex_id = :c AND l.status = 'approved' AND l.deleted_at IS NULL AND :today BETWEEN l.start_date AND l.end_date ORDER BY p.full_name`, rep),
    sel(`SELECT e.id, e.employee_code, p.full_name, (e.eps_name IS NULL) AS no_eps, (e.pension_fund IS NULL) AS no_pension, (e.arl_name IS NULL) AS no_arl, (e.compensation_fund IS NULL) AS no_caja
          FROM employees e JOIN persons p ON p.id = e.person_id WHERE e.complex_id = :c AND e.deleted_at IS NULL AND e.employment_status = 'active' AND e.employment_origin = 'direct'
          AND (e.eps_name IS NULL OR e.pension_fund IS NULL OR e.arl_name IS NULL OR e.compensation_fund IS NULL) ORDER BY p.full_name`, rep),
  ]);
  return ok({ today, days: req.query.days, contractsExpiring: await contracts.expiring(req.ctx, req.query.days), trialPeriodsEnding: trial, activeWithoutContract: noContract, onLeaveToday: leaveToday, missingSocialSecurity: missing });
}));

/** Indicadores (incluyen salarios: requieren permiso de nómina). */
r.get('/stats', authorize('payroll.view'), validate({ query: z.object({ from: date.optional(), to: date.optional() }) }), route(async (req) => {
  const today = localParts(new Date(), req.ctx.timezone || 'America/Bogota').date;
  const rep = { c: req.ctx.complexId, from: req.query.from || `${today.slice(0, 7)}-01`, to: req.query.to || today };
  const [byStatus, byOrigin, byCategory, [pay], [ot], [att], leaves] = await Promise.all([
    sel(`SELECT employment_status AS status, count(*)::int AS n FROM employees WHERE complex_id = :c AND deleted_at IS NULL GROUP BY 1 ORDER BY n DESC`, rep),
    sel(`SELECT employment_origin AS origin, count(*)::int AS n FROM employees WHERE complex_id = :c AND deleted_at IS NULL AND employment_status <> 'terminated' GROUP BY 1`, rep),
    sel(`SELECT COALESCE(jp.category::text, 'sin cargo') AS category, count(*)::int AS n FROM employees e LEFT JOIN job_positions jp ON jp.id = e.position_id WHERE e.complex_id = :c AND e.deleted_at IS NULL AND e.employment_status <> 'terminated' GROUP BY 1 ORDER BY n DESC`, rep),
    sel(`SELECT count(*)::int AS contracts, COALESCE(round(avg(base_salary)), 0) AS avg_salary, COALESCE(sum(base_salary), 0) AS payroll_base FROM employment_contracts WHERE complex_id = :c AND status = 'active' AND deleted_at IS NULL`, rep),
    sel(`SELECT COALESCE(sum(hours), 0) AS hours, COALESCE(sum(amount), 0) AS amount FROM overtime_records WHERE complex_id = :c AND status = 'approved' AND deleted_at IS NULL AND work_date BETWEEN :from AND :to`, rep),
    sel(`SELECT count(*) FILTER (WHERE status = 'late')::int AS late, count(*) FILTER (WHERE status = 'absent')::int AS absences, count(*) FILTER (WHERE status = 'justified_absence')::int AS justified,
                COALESCE(round(sum(worked_minutes) / 60.0, 1), 0) AS worked_hours FROM attendance_records WHERE complex_id = :c AND deleted_at IS NULL AND work_date BETWEEN :from AND :to`, rep),
    sel(`SELECT leave_type AS type, count(*)::int AS requests, COALESCE(sum(days_count), 0) AS days FROM leave_requests WHERE complex_id = :c AND status = 'approved' AND deleted_at IS NULL AND start_date <= :to AND end_date >= :from GROUP BY 1 ORDER BY days DESC`, rep),
  ]);
  return ok({ range: { from: rep.from, to: rep.to }, headcount: { byStatus, byOrigin, byCategory }, salaries: { activeContracts: pay.contracts, averageSalary: pay.avg_salary, monthlyBase: pay.payroll_base },
    overtime: { hours: ot.hours, amount: ot.amount }, attendance: { lateCount: att.late, absences: att.absences, justifiedAbsences: att.justified, workedHours: att.worked_hours }, leaves });
}));
module.exports = r;
