'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: expense_categories)
module.exports = (sequelize, DataTypes) => sequelize.define('ExpenseCategory', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    parentId: { type: DataTypes.UUID, allowNull: true, field: 'parent_id' },
    code: { type: DataTypes.STRING(30), allowNull: false, field: 'code' },
    name: { type: DataTypes.STRING(150), allowNull: false, field: 'name' },
    accountingAccountId: { type: DataTypes.UUID, allowNull: true, field: 'accounting_account_id' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'expense_categories', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
