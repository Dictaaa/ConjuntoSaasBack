'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: attendance_records)
module.exports = (sequelize, DataTypes) => sequelize.define('AttendanceRecord', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
    employeeShiftId: { type: DataTypes.UUID, allowNull: true, field: 'employee_shift_id' },
    workDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'work_date' },
    checkInAt: { type: DataTypes.DATE, allowNull: true, field: 'check_in_at' },
    checkOutAt: { type: DataTypes.DATE, allowNull: true, field: 'check_out_at' },
    checkInSource: { type: DataTypes.ENUM('manual', 'biometric', 'app', 'rfid', 'gatehouse'), allowNull: true, field: 'check_in_source' },
    checkOutSource: { type: DataTypes.ENUM('manual', 'biometric', 'app', 'rfid', 'gatehouse'), allowNull: true, field: 'check_out_source' },
    workedMinutes: { type: DataTypes.INTEGER, allowNull: true, field: 'worked_minutes' },
    status: { type: DataTypes.ENUM('present', 'late', 'absent', 'justified_absence', 'rest_day', 'holiday'), allowNull: true, field: 'status' },
    latitude: { type: DataTypes.DECIMAL(9, 6), allowNull: true, field: 'latitude' },
    longitude: { type: DataTypes.DECIMAL(9, 6), allowNull: true, field: 'longitude' },
    approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'attendance_records', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
