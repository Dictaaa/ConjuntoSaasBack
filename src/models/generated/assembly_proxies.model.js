'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: assembly_proxies)
module.exports = (sequelize, DataTypes) => sequelize.define('AssemblyProxy', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    assemblyId: { type: DataTypes.UUID, allowNull: false, field: 'assembly_id' },
    unitId: { type: DataTypes.UUID, allowNull: false, field: 'unit_id' },
    grantorPersonId: { type: DataTypes.UUID, allowNull: false, field: 'grantor_person_id' },
    proxyPersonId: { type: DataTypes.UUID, allowNull: false, field: 'proxy_person_id' },
    status: { type: DataTypes.ENUM('pending', 'validated', 'rejected', 'revoked'), allowNull: true, field: 'status' },
    grantedAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'granted_at' },
    validUntil: { type: DataTypes.DATEONLY, allowNull: true, field: 'valid_until' },
    documentId: { type: DataTypes.UUID, allowNull: true, field: 'document_id' },
    validatedBy: { type: DataTypes.UUID, allowNull: true, field: 'validated_by' },
    validatedAt: { type: DataTypes.DATE, allowNull: true, field: 'validated_at' },
    rejectionReason: { type: DataTypes.TEXT, allowNull: true, field: 'rejection_reason' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'assembly_proxies', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
