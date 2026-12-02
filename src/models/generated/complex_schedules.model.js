'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: complex_schedules)
module.exports = (sequelize, DataTypes) => sequelize.define('ComplexSchedule', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    scheduleType: { type: DataTypes.ENUM('administration', 'gatehouse', 'quiet_hours', 'moving', 'visitors', 'maintenance', 'other'), allowNull: false, field: 'schedule_type' },
    dayOfWeek: { type: DataTypes.SMALLINT, allowNull: false, field: 'day_of_week' },
    openTime: { type: DataTypes.TIME, allowNull: true, field: 'open_time' },
    closeTime: { type: DataTypes.TIME, allowNull: true, field: 'close_time' },
    isClosed: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_closed' },
    notes: { type: DataTypes.STRING(255), allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'complex_schedules', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
