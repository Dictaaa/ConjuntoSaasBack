'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: reservation_damages)
module.exports = (sequelize, DataTypes) => sequelize.define('ReservationDamage', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    reservationId: { type: DataTypes.UUID, allowNull: false, field: 'reservation_id' },
    description: { type: DataTypes.TEXT, allowNull: false, field: 'description' },
    status: { type: DataTypes.ENUM('reported', 'assessed', 'charged', 'waived', 'resolved'), allowNull: true, field: 'status' },
    estimatedCost: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'estimated_cost' },
    finalCost: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'final_cost' },
    chargedAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'charged_amount' },
    invoiceId: { type: DataTypes.UUID, allowNull: true, field: 'invoice_id' },
    reportedBy: { type: DataTypes.UUID, allowNull: true, field: 'reported_by' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'reservation_damages', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
