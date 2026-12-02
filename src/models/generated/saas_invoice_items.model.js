'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: saas_invoice_items)
module.exports = (sequelize, DataTypes) => sequelize.define('SaasInvoiceItem', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    invoiceId: { type: DataTypes.UUID, allowNull: false, field: 'invoice_id' },
    description: { type: DataTypes.STRING(255), allowNull: false, field: 'description' },
    quantity: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'quantity' },
    unitPrice: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'unit_price' },
    total: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'total', set() { /* columna generada por PostgreSQL: solo lectura */ } },
}, { tableName: 'saas_invoice_items', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
