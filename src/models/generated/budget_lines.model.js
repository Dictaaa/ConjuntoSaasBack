'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: budget_lines)
module.exports = (sequelize, DataTypes) => sequelize.define('BudgetLine', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    budgetId: { type: DataTypes.UUID, allowNull: false, field: 'budget_id' },
    lineType: { type: DataTypes.ENUM('income', 'expense'), allowNull: false, field: 'line_type' },
    expenseCategoryId: { type: DataTypes.UUID, allowNull: true, field: 'expense_category_id' },
    feeConceptId: { type: DataTypes.UUID, allowNull: true, field: 'fee_concept_id' },
    month: { type: DataTypes.SMALLINT, allowNull: false, field: 'month' },
    amount: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'amount' },
    notes: { type: DataTypes.STRING(255), allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'budget_lines', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
