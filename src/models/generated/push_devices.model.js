'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: push_devices)
module.exports = (sequelize, DataTypes) => sequelize.define('PushDevice', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
    platform: { type: DataTypes.ENUM('ios', 'android', 'web'), allowNull: false, field: 'platform' },
    deviceToken: { type: DataTypes.TEXT, allowNull: false, field: 'device_token' },
    deviceName: { type: DataTypes.STRING(120), allowNull: true, field: 'device_name' },
    appVersion: { type: DataTypes.STRING(20), allowNull: true, field: 'app_version' },
    lastSeenAt: { type: DataTypes.DATE, allowNull: true, field: 'last_seen_at' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
}, { tableName: 'push_devices', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
