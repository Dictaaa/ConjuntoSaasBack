'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: bank_transactions)
module.exports = (sequelize, DataTypes) => sequelize.define('BankTransaction', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    bankAccountId: { type: DataTypes.UUID, allowNull: false, field: 'bank_account_id' },
    transactionDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'transaction_date' },
    valueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'value_date' },
    description: { type: DataTypes.STRING(255), allowNull: true, field: 'description' },
    reference: { type: DataTypes.STRING(100), allowNull: true, field: 'reference' },
    amount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'amount' },
    balanceAfter: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'balance_after' },
    externalId: { type: DataTypes.STRING(100), allowNull: true, field: 'external_id' },
    importBatch: { type: DataTypes.STRING(60), allowNull: true, field: 'import_batch' },
    isReconciled: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_reconciled' },
    reconciledAt: { type: DataTypes.DATE, allowNull: true, field: 'reconciled_at' },
    reconciledBy: { type: DataTypes.UUID, allowNull: true, field: 'reconciled_by' },
    paymentId: { type: DataTypes.UUID, allowNull: true, field: 'payment_id' },
    expensePaymentId: { type: DataTypes.UUID, allowNull: true, field: 'expense_payment_id' },
    additionalIncomeId: { type: DataTypes.UUID, allowNull: true, field: 'additional_income_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'bank_transactions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
