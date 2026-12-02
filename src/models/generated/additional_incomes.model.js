'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: additional_incomes)
module.exports = (sequelize, DataTypes) => sequelize.define('AdditionalIncome', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    incomeNumber: { type: DataTypes.STRING(30), allowNull: false, field: 'income_number' },
    feeConceptId: { type: DataTypes.UUID, allowNull: true, field: 'fee_concept_id' },
    bankAccountId: { type: DataTypes.UUID, allowNull: true, field: 'bank_account_id' },
    payerPersonId: { type: DataTypes.UUID, allowNull: true, field: 'payer_person_id' },
    payerProviderId: { type: DataTypes.UUID, allowNull: true, field: 'payer_provider_id' },
    journalEntryId: { type: DataTypes.UUID, allowNull: true, field: 'journal_entry_id' },
    documentId: { type: DataTypes.UUID, allowNull: true, field: 'document_id' },
    concept: { type: DataTypes.STRING(255), allowNull: false, field: 'concept' },
    incomeDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'income_date' },
    amount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'amount' },
    paymentMethod: { type: DataTypes.ENUM('cash', 'bank_transfer', 'bank_deposit', 'check', 'debit_card', 'credit_card', 'pse', 'nequi', 'daviplata', 'online_gateway', 'credit_balance', 'other'), allowNull: true, field: 'payment_method' },
    reference: { type: DataTypes.STRING(100), allowNull: true, field: 'reference' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'additional_incomes', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
