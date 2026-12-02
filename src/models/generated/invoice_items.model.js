'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: invoice_items)
module.exports = (sequelize, DataTypes) => sequelize.define('InvoiceItem', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    invoiceId: { type: DataTypes.UUID, allowNull: false, field: 'invoice_id' },
    feeConceptId: { type: DataTypes.UUID, allowNull: true, field: 'fee_concept_id' },
    description: { type: DataTypes.STRING(255), allowNull: false, field: 'description' },
    quantity: { type: DataTypes.DECIMAL(12, 3), allowNull: true, field: 'quantity' },
    unitPrice: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'unit_price' },
    discountAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'discount_amount' },
    taxRate: { type: DataTypes.DECIMAL(5, 2), allowNull: true, field: 'tax_rate' },
    netAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'net_amount', set() { /* columna generada por PostgreSQL: solo lectura */ } },
    taxAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'tax_amount', set() { /* columna generada por PostgreSQL: solo lectura */ } },
    totalAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'total_amount', set() { /* columna generada por PostgreSQL: solo lectura */ } },
    referenceType: { type: DataTypes.STRING(60), allowNull: true, field: 'reference_type' },
    referenceId: { type: DataTypes.UUID, allowNull: true, field: 'reference_id' },
    sortOrder: { type: DataTypes.SMALLINT, allowNull: true, field: 'sort_order' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'invoice_items', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
