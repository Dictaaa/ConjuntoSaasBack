'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: employee_shifts)
module.exports = (sequelize, DataTypes) => sequelize.define('EmployeeShift', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
    shiftId: { type: DataTypes.UUID, allowNull: false, field: 'shift_id' },
    workDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'work_date' },
    postAccessPointId: { type: DataTypes.UUID, allowNull: true, field: 'post_access_point_id' },
    postDescription: { type: DataTypes.STRING(150), allowNull: true, field: 'post_description' },
    status: { type: DataTypes.ENUM('scheduled', 'worked', 'absent', 'swapped', 'cancelled'), allowNull: true, field: 'status' },
    replacedByEmployeeId: { type: DataTypes.UUID, allowNull: true, field: 'replaced_by_employee_id' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'employee_shifts', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
