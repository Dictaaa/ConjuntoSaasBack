'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: expense_payments)
module.exports = (sequelize, DataTypes) => sequelize.define('ExpensePayment', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    expenseId: { type: DataTypes.UUID, allowNull: false, field: 'expense_id' },
    bankAccountId: { type: DataTypes.UUID, allowNull: true, field: 'bank_account_id' },
    journalEntryId: { type: DataTypes.UUID, allowNull: true, field: 'journal_entry_id' },
    paymentNumber: { type: DataTypes.STRING(30), allowNull: false, field: 'payment_number' },
    paymentDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'payment_date' },
    amount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'amount' },
    paymentMethod: { type: DataTypes.ENUM('cash', 'bank_transfer', 'bank_deposit', 'check', 'debit_card', 'credit_card', 'pse', 'nequi', 'daviplata', 'online_gateway', 'credit_balance', 'other'), allowNull: true, field: 'payment_method' },
    status: { type: DataTypes.ENUM('pending', 'confirmed', 'rejected', 'reversed'), allowNull: true, field: 'status' },
    reference: { type: DataTypes.STRING(100), allowNull: true, field: 'reference' },
    paidBy: { type: DataTypes.UUID, allowNull: true, field: 'paid_by' },
    proofFileId: { type: DataTypes.UUID, allowNull: true, field: 'proof_file_id' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'expense_payments', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
