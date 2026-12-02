'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: employee_tasks)
module.exports = (sequelize, DataTypes) => sequelize.define('EmployeeTask', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
    workOrderId: { type: DataTypes.UUID, allowNull: true, field: 'work_order_id' },
    assignedBy: { type: DataTypes.UUID, allowNull: true, field: 'assigned_by' },
    title: { type: DataTypes.STRING(200), allowNull: false, field: 'title' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    locationDescription: { type: DataTypes.STRING(255), allowNull: true, field: 'location_description' },
    priority: { type: DataTypes.ENUM('low', 'medium', 'high', 'urgent', 'emergency'), allowNull: true, field: 'priority' },
    status: { type: DataTypes.ENUM('pending', 'in_progress', 'completed', 'cancelled', 'overdue'), allowNull: true, field: 'status' },
    dueAt: { type: DataTypes.DATE, allowNull: true, field: 'due_at' },
    completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' },
    recurrenceRule: { type: DataTypes.TEXT, allowNull: true, field: 'recurrence_rule' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'employee_tasks', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
