'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: user_tokens)
module.exports = (sequelize, DataTypes) => sequelize.define('UserToken', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
    tokenType: { type: DataTypes.ENUM('email_verification', 'password_reset', 'phone_verification', 'invitation', 'magic_link'), allowNull: false, field: 'token_type' },
    tokenHash: { type: DataTypes.TEXT, allowNull: false, field: 'token_hash' },
    expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' },
    usedAt: { type: DataTypes.DATE, allowNull: true, field: 'used_at' },
    metadata: { type: DataTypes.JSONB, allowNull: true, field: 'metadata' },
}, { tableName: 'user_tokens', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
