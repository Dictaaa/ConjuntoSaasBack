'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: employee_novelties)
module.exports = (sequelize, DataTypes) => sequelize.define('EmployeeNovelty', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
    noveltyType: { type: DataTypes.ENUM('late_arrival', 'absence', 'permission', 'memorandum', 'disciplinary', 'commendation', 'work_accident', 'equipment_incident', 'other'), allowNull: false, field: 'novelty_type' },
    noveltyDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'novelty_date' },
    description: { type: DataTypes.TEXT, allowNull: false, field: 'description' },
    affectsPayroll: { type: DataTypes.BOOLEAN, allowNull: true, field: 'affects_payroll' },
    amount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'amount' },
    reportedBy: { type: DataTypes.UUID, allowNull: true, field: 'reported_by' },
    documentId: { type: DataTypes.UUID, allowNull: true, field: 'document_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'employee_novelties', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
