'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: work_order_costs)
module.exports = (sequelize, DataTypes) => sequelize.define('WorkOrderCost', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    workOrderId: { type: DataTypes.UUID, allowNull: false, field: 'work_order_id' },
    providerId: { type: DataTypes.UUID, allowNull: true, field: 'provider_id' },
    costType: { type: DataTypes.ENUM('labor', 'material', 'service', 'transport', 'other'), allowNull: true, field: 'cost_type' },
    description: { type: DataTypes.STRING(255), allowNull: false, field: 'description' },
    quantity: { type: DataTypes.DECIMAL(12, 3), allowNull: true, field: 'quantity' },
    unitCost: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'unit_cost' },
    totalCost: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'total_cost', set() { /* columna generada por PostgreSQL: solo lectura */ } },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'work_order_costs', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
