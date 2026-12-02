'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: gateway_transaction_invoices)
module.exports = (sequelize, DataTypes) => sequelize.define('GatewayTransactionInvoice', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    gatewayTransactionId: { type: DataTypes.UUID, allowNull: false, field: 'gateway_transaction_id' },
    invoiceId: { type: DataTypes.UUID, allowNull: false, field: 'invoice_id' },
    amount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'amount' },
}, { tableName: 'gateway_transaction_invoices', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
