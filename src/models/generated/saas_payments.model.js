'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: saas_payments)
module.exports = (sequelize, DataTypes) => sequelize.define('SaasPayment', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    invoiceId: { type: DataTypes.UUID, allowNull: false, field: 'invoice_id' },
    companyId: { type: DataTypes.UUID, allowNull: false, field: 'company_id' },
    amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'amount' },
    paymentMethod: { type: DataTypes.STRING(40), allowNull: true, field: 'payment_method' },
    gatewayProvider: { type: DataTypes.ENUM('wompi', 'payu', 'epayco', 'mercadopago', 'placetopay', 'stripe', 'other'), allowNull: true, field: 'gateway_provider' },
    transactionId: { type: DataTypes.STRING(120), allowNull: true, field: 'transaction_id' },
    status: { type: DataTypes.ENUM('pending', 'confirmed', 'rejected', 'reversed'), allowNull: true, field: 'status' },
    paidAt: { type: DataTypes.DATE, allowNull: true, field: 'paid_at' },
    rawResponse: { type: DataTypes.JSONB, allowNull: true, field: 'raw_response' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'saas_payments', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
