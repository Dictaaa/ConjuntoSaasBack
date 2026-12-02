'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: user_sessions)
module.exports = (sequelize, DataTypes) => sequelize.define('UserSession', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
    refreshTokenHash: { type: DataTypes.TEXT, allowNull: false, field: 'refresh_token_hash' },
    ipAddress: { type: DataTypes.INET, allowNull: true, field: 'ip_address' },
    userAgent: { type: DataTypes.TEXT, allowNull: true, field: 'user_agent' },
    deviceName: { type: DataTypes.STRING(120), allowNull: true, field: 'device_name' },
    expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' },
    lastUsedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_used_at' },
    revokedAt: { type: DataTypes.DATE, allowNull: true, field: 'revoked_at' },
}, { tableName: 'user_sessions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
