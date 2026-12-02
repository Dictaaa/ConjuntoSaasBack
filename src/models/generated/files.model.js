'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: files)
module.exports = (sequelize, DataTypes) => sequelize.define('File', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    storageProvider: { type: DataTypes.STRING(20), allowNull: true, field: 'storage_provider' },
    bucket: { type: DataTypes.STRING(120), allowNull: true, field: 'bucket' },
    storageKey: { type: DataTypes.TEXT, allowNull: false, field: 'storage_key' },
    originalName: { type: DataTypes.STRING(255), allowNull: false, field: 'original_name' },
    mimeType: { type: DataTypes.STRING(120), allowNull: true, field: 'mime_type' },
    sizeBytes: { type: DataTypes.BIGINT, allowNull: true, field: 'size_bytes' },
    checksumSha256: { type: DataTypes.CHAR(64), allowNull: true, field: 'checksum_sha256' },
    width: { type: DataTypes.INTEGER, allowNull: true, field: 'width' },
    height: { type: DataTypes.INTEGER, allowNull: true, field: 'height' },
    isPublic: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_public' },
    uploadedBy: { type: DataTypes.UUID, allowNull: true, field: 'uploaded_by' },
    metadata: { type: DataTypes.JSONB, allowNull: true, field: 'metadata' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'files', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
