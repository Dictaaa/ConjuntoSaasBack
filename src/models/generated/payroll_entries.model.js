'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: payroll_entries)
module.exports = (sequelize, DataTypes) => sequelize.define('PayrollEntry', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    payrollPeriodId: { type: DataTypes.UUID, allowNull: false, field: 'payroll_period_id' },
    employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
    contractId: { type: DataTypes.UUID, allowNull: true, field: 'contract_id' },
    expenseId: { type: DataTypes.UUID, allowNull: true, field: 'expense_id' },
    baseSalary: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'base_salary' },
    daysWorked: { type: DataTypes.DECIMAL(5, 1), allowNull: true, field: 'days_worked' },
    earningsTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'earnings_total' },
    deductionsTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'deductions_total' },
    employerContributionsTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'employer_contributions_total' },
    provisionsTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'provisions_total' },
    netPay: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'net_pay', set() { /* columna generada por PostgreSQL: solo lectura */ } },
    status: { type: DataTypes.ENUM('draft', 'calculated', 'approved', 'paid', 'void'), allowNull: true, field: 'status' },
    paidAt: { type: DataTypes.DATE, allowNull: true, field: 'paid_at' },
    paymentMethod: { type: DataTypes.ENUM('cash', 'bank_transfer', 'bank_deposit', 'check', 'debit_card', 'credit_card', 'pse', 'nequi', 'daviplata', 'online_gateway', 'credit_balance', 'other'), allowNull: true, field: 'payment_method' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'payroll_entries', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
