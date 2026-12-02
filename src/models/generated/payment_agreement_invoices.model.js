'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: payment_agreement_invoices)
module.exports = (sequelize, DataTypes) => sequelize.define('PaymentAgreementInvoice', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    agreementId: { type: DataTypes.UUID, allowNull: false, field: 'agreement_id' },
    invoiceId: { type: DataTypes.UUID, allowNull: false, field: 'invoice_id' },
    balanceAtAgreement: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'balance_at_agreement' },
}, { tableName: 'payment_agreement_invoices', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
