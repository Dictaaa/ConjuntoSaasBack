'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: access_points)
module.exports = (sequelize, DataTypes) => sequelize.define('AccessPoint', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    buildingId: { type: DataTypes.UUID, allowNull: true, field: 'building_id' },
    code: { type: DataTypes.STRING(30), allowNull: false, field: 'code' },
    name: { type: DataTypes.STRING(120), allowNull: false, field: 'name' },
    accessPointType: { type: DataTypes.ENUM('main_gate', 'pedestrian', 'vehicular', 'service', 'tower_lobby', 'garage', 'other'), allowNull: true, field: 'access_point_type' },
    locationDescription: { type: DataTypes.STRING(255), allowNull: true, field: 'location_description' },
    deviceInfo: { type: DataTypes.JSONB, allowNull: true, field: 'device_info' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'access_points', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
