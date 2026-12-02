'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: api_keys)
module.exports = (sequelize, DataTypes) => sequelize.define('ApiKey', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    companyId: { type: DataTypes.UUID, allowNull: true, field: 'company_id' },
    complexId: { type: DataTypes.UUID, allowNull: true, field: 'complex_id' },
    name: { type: DataTypes.STRING(100), allowNull: false, field: 'name' },
    keyPrefix: { type: DataTypes.STRING(12), allowNull: false, field: 'key_prefix' },
    keyHash: { type: DataTypes.TEXT, allowNull: false, field: 'key_hash' },
    scopes: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: true, field: 'scopes' },
    lastUsedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_used_at' },
    expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
    revokedAt: { type: DataTypes.DATE, allowNull: true, field: 'revoked_at' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'api_keys', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
