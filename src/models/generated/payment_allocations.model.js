'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: payment_allocations)
module.exports = (sequelize, DataTypes) => sequelize.define('PaymentAllocation', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    paymentId: { type: DataTypes.UUID, allowNull: false, field: 'payment_id' },
    invoiceId: { type: DataTypes.UUID, allowNull: false, field: 'invoice_id' },
    invoiceItemId: { type: DataTypes.UUID, allowNull: true, field: 'invoice_item_id' },
    allocationType: { type: DataTypes.ENUM('principal', 'interest', 'other'), allowNull: true, field: 'allocation_type' },
    amount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'amount' },
    appliedAt: { type: DataTypes.DATE, allowNull: true, field: 'applied_at' },
    reversedAt: { type: DataTypes.DATE, allowNull: true, field: 'reversed_at' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'payment_allocations', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
