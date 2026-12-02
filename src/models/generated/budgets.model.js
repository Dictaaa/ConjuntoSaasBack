'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: budgets)
module.exports = (sequelize, DataTypes) => sequelize.define('Budget', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    fiscalYear: { type: DataTypes.SMALLINT, allowNull: false, field: 'fiscal_year' },
    name: { type: DataTypes.STRING(150), allowNull: false, field: 'name' },
    status: { type: DataTypes.ENUM('draft', 'submitted', 'approved', 'executing', 'closed', 'rejected'), allowNull: true, field: 'status' },
    totalIncome: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'total_income' },
    totalExpense: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'total_expense' },
    approvedInAssemblyId: { type: DataTypes.UUID, allowNull: true, field: 'approved_in_assembly_id' },
    approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
    approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'budgets', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
