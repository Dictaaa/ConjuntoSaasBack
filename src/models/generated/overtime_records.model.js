'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: overtime_records)
module.exports = (sequelize, DataTypes) => sequelize.define('OvertimeRecord', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
    payrollPeriodId: { type: DataTypes.UUID, allowNull: true, field: 'payroll_period_id' },
    workDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'work_date' },
    overtimeType: { type: DataTypes.ENUM('day_overtime', 'night_overtime', 'sunday_holiday_day', 'sunday_holiday_night', 'sunday_holiday_overtime_day', 'sunday_holiday_overtime_night', 'night_surcharge'), allowNull: false, field: 'overtime_type' },
    hours: { type: DataTypes.DECIMAL(5, 2), allowNull: false, field: 'hours' },
    multiplier: { type: DataTypes.DECIMAL(4, 2), allowNull: true, field: 'multiplier' },
    hourlyRate: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'hourly_rate' },
    amount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'amount' },
    status: { type: DataTypes.ENUM('pending', 'approved', 'rejected', 'cancelled'), allowNull: true, field: 'status' },
    approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
    approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'overtime_records', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
