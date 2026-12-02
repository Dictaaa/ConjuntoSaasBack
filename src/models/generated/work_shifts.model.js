'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: work_shifts)
module.exports = (sequelize, DataTypes) => sequelize.define('WorkShift', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    code: { type: DataTypes.STRING(20), allowNull: false, field: 'code' },
    name: { type: DataTypes.STRING(100), allowNull: false, field: 'name' },
    startTime: { type: DataTypes.TIME, allowNull: false, field: 'start_time' },
    endTime: { type: DataTypes.TIME, allowNull: false, field: 'end_time' },
    breakMinutes: { type: DataTypes.SMALLINT, allowNull: true, field: 'break_minutes' },
    isNight: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_night' },
    color: { type: DataTypes.STRING(9), allowNull: true, field: 'color' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'work_shifts', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
