'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: payment_agreements)
module.exports = (sequelize, DataTypes) => sequelize.define('PaymentAgreement', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    unitId: { type: DataTypes.UUID, allowNull: false, field: 'unit_id' },
    personId: { type: DataTypes.UUID, allowNull: false, field: 'person_id' },
    agreementNumber: { type: DataTypes.STRING(30), allowNull: false, field: 'agreement_number' },
    totalDebt: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'total_debt' },
    downPayment: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'down_payment' },
    financedAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'financed_amount' },
    installmentsCount: { type: DataTypes.SMALLINT, allowNull: false, field: 'installments_count' },
    annualInterestRate: { type: DataTypes.DECIMAL(8, 4), allowNull: true, field: 'annual_interest_rate' },
    startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
    status: { type: DataTypes.ENUM('draft', 'active', 'completed', 'defaulted', 'cancelled'), allowNull: true, field: 'status' },
    signedDocumentId: { type: DataTypes.UUID, allowNull: true, field: 'signed_document_id' },
    approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
    approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
    defaultedAt: { type: DataTypes.DATE, allowNull: true, field: 'defaulted_at' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'payment_agreements', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
