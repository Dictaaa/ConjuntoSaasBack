'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: common_area_schedules)
module.exports = (sequelize, DataTypes) => sequelize.define('CommonAreaSchedule', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    commonAreaId: { type: DataTypes.UUID, allowNull: false, field: 'common_area_id' },
    dayOfWeek: { type: DataTypes.SMALLINT, allowNull: false, field: 'day_of_week' },
    openTime: { type: DataTypes.TIME, allowNull: false, field: 'open_time' },
    closeTime: { type: DataTypes.TIME, allowNull: false, field: 'close_time' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'common_area_schedules', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
