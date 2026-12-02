'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: vacation_balances)
module.exports = (sequelize, DataTypes) => sequelize.define('VacationBalance', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
    periodStart: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_start' },
    periodEnd: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_end' },
    daysEarned: { type: DataTypes.DECIMAL(5, 1), allowNull: true, field: 'days_earned' },
    daysTaken: { type: DataTypes.DECIMAL(5, 1), allowNull: true, field: 'days_taken' },
    daysCompensated: { type: DataTypes.DECIMAL(5, 1), allowNull: true, field: 'days_compensated' },
    daysBalance: { type: DataTypes.DECIMAL(5, 1), allowNull: true, field: 'days_balance', set() { /* columna generada por PostgreSQL: solo lectura */ } },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'vacation_balances', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
