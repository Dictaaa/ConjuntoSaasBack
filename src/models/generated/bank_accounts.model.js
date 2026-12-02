'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: bank_accounts)
module.exports = (sequelize, DataTypes) => sequelize.define('BankAccount', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    bankName: { type: DataTypes.STRING(100), allowNull: false, field: 'bank_name' },
    accountType: { type: DataTypes.ENUM('savings', 'checking', 'cash', 'other'), allowNull: true, field: 'account_type' },
    accountNumber: { type: DataTypes.STRING(40), allowNull: false, field: 'account_number' },
    holderName: { type: DataTypes.STRING(200), allowNull: true, field: 'holder_name' },
    holderTaxId: { type: DataTypes.STRING(30), allowNull: true, field: 'holder_tax_id' },
    currency: { type: DataTypes.CHAR(3), allowNull: true, field: 'currency' },
    openingBalance: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'opening_balance' },
    openingBalanceDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'opening_balance_date' },
    accountingAccountId: { type: DataTypes.UUID, allowNull: true, field: 'accounting_account_id' },
    isDefault: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_default' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'bank_accounts', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
