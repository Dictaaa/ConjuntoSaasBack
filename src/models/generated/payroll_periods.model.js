'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: payroll_periods)
module.exports = (sequelize, DataTypes) => sequelize.define('PayrollPeriod', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    periodType: { type: DataTypes.ENUM('monthly', 'biweekly', 'weekly'), allowNull: true, field: 'period_type' },
    periodStart: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_start' },
    periodEnd: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_end' },
    paymentDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'payment_date' },
    status: { type: DataTypes.ENUM('draft', 'calculated', 'approved', 'paid', 'void'), allowNull: true, field: 'status' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'payroll_periods', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
