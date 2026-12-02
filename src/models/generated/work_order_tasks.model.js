'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: work_order_tasks)
module.exports = (sequelize, DataTypes) => sequelize.define('WorkOrderTask', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    workOrderId: { type: DataTypes.UUID, allowNull: false, field: 'work_order_id' },
    description: { type: DataTypes.STRING(255), allowNull: false, field: 'description' },
    isCompleted: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_completed' },
    completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' },
    completedBy: { type: DataTypes.UUID, allowNull: true, field: 'completed_by' },
    sortOrder: { type: DataTypes.SMALLINT, allowNull: true, field: 'sort_order' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'work_order_tasks', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
