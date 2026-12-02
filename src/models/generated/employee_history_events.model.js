'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: employee_history_events)
module.exports = (sequelize, DataTypes) => sequelize.define('EmployeeHistoryEvent', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
    eventType: { type: DataTypes.ENUM('hire', 'promotion', 'transfer', 'salary_change', 'contract_change', 'termination', 'rehire', 'other'), allowNull: false, field: 'event_type' },
    eventDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'event_date' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    fromValue: { type: DataTypes.JSONB, allowNull: true, field: 'from_value' },
    toValue: { type: DataTypes.JSONB, allowNull: true, field: 'to_value' },
    documentId: { type: DataTypes.UUID, allowNull: true, field: 'document_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'employee_history_events', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
