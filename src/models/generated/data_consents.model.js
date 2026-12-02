'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: data_consents)
module.exports = (sequelize, DataTypes) => sequelize.define('DataConsent', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    personId: { type: DataTypes.UUID, allowNull: false, field: 'person_id' },
    purpose: { type: DataTypes.STRING(120), allowNull: false, field: 'purpose' },
    policyVersion: { type: DataTypes.STRING(20), allowNull: true, field: 'policy_version' },
    granted: { type: DataTypes.BOOLEAN, allowNull: true, field: 'granted' },
    grantedAt: { type: DataTypes.DATE, allowNull: true, field: 'granted_at' },
    revokedAt: { type: DataTypes.DATE, allowNull: true, field: 'revoked_at' },
    channel: { type: DataTypes.STRING(30), allowNull: true, field: 'channel' },
    ipAddress: { type: DataTypes.INET, allowNull: true, field: 'ip_address' },
    evidenceFileId: { type: DataTypes.UUID, allowNull: true, field: 'evidence_file_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'data_consents', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
