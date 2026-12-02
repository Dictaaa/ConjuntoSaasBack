'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: work_order_assignments)
module.exports = (sequelize, DataTypes) => sequelize.define('WorkOrderAssignment', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    workOrderId: { type: DataTypes.UUID, allowNull: false, field: 'work_order_id' },
    employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
    role: { type: DataTypes.STRING(20), allowNull: true, field: 'role' },
    assignedAt: { type: DataTypes.DATE, allowNull: true, field: 'assigned_at' },
    hoursWorked: { type: DataTypes.DECIMAL(6, 2), allowNull: true, field: 'hours_worked' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'work_order_assignments', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
