'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: employment_contracts)
module.exports = (sequelize, DataTypes) => sequelize.define('EmploymentContract', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
    positionId: { type: DataTypes.UUID, allowNull: true, field: 'position_id' },
    documentId: { type: DataTypes.UUID, allowNull: true, field: 'document_id' },
    contractType: { type: DataTypes.ENUM('indefinite', 'fixed_term', 'work_or_labor', 'service_provision', 'apprenticeship', 'daily_wage'), allowNull: false, field: 'contract_type' },
    salaryType: { type: DataTypes.ENUM('ordinary', 'integral'), allowNull: true, field: 'salary_type' },
    status: { type: DataTypes.ENUM('draft', 'active', 'expired', 'terminated', 'renewed', 'cancelled'), allowNull: true, field: 'status' },
    startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
    endDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'end_date' },
    baseSalary: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'base_salary' },
    receivesTransportAllowance: { type: DataTypes.BOOLEAN, allowNull: true, field: 'receives_transport_allowance' },
    weeklyHours: { type: DataTypes.DECIMAL(4, 1), allowNull: true, field: 'weekly_hours' },
    arlRiskClass: { type: DataTypes.SMALLINT, allowNull: true, field: 'arl_risk_class' },
    trialPeriodEnd: { type: DataTypes.DATEONLY, allowNull: true, field: 'trial_period_end' },
    signedAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'signed_at' },
    terminatedAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'terminated_at' },
    terminationReason: { type: DataTypes.TEXT, allowNull: true, field: 'termination_reason' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'employment_contracts', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
