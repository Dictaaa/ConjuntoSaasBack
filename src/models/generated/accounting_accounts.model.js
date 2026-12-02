'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: accounting_accounts)
module.exports = (sequelize, DataTypes) => sequelize.define('AccountingAccount', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    parentId: { type: DataTypes.UUID, allowNull: true, field: 'parent_id' },
    code: { type: DataTypes.STRING(20), allowNull: false, field: 'code' },
    name: { type: DataTypes.STRING(200), allowNull: false, field: 'name' },
    accountType: { type: DataTypes.ENUM('asset', 'liability', 'equity', 'income', 'expense', 'cost', 'memo'), allowNull: false, field: 'account_type' },
    normalBalance: { type: DataTypes.STRING(6), allowNull: true, field: 'normal_balance' },
    allowsMovements: { type: DataTypes.BOOLEAN, allowNull: true, field: 'allows_movements' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'accounting_accounts', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
