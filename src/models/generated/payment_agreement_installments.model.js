'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: payment_agreement_installments)
module.exports = (sequelize, DataTypes) => sequelize.define('PaymentAgreementInstallment', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    agreementId: { type: DataTypes.UUID, allowNull: false, field: 'agreement_id' },
    installmentNumber: { type: DataTypes.SMALLINT, allowNull: false, field: 'installment_number' },
    dueDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'due_date' },
    principalAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'principal_amount' },
    interestAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'interest_amount' },
    amount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'amount' },
    paidAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'paid_amount' },
    status: { type: DataTypes.ENUM('pending', 'partial', 'paid', 'overdue', 'cancelled'), allowNull: true, field: 'status' },
    paidAt: { type: DataTypes.DATE, allowNull: true, field: 'paid_at' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'payment_agreement_installments', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
