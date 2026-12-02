'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: clearance_certificates)
module.exports = (sequelize, DataTypes) => sequelize.define('ClearanceCertificate', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    unitId: { type: DataTypes.UUID, allowNull: false, field: 'unit_id' },
    personId: { type: DataTypes.UUID, allowNull: true, field: 'person_id' },
    certificateNumber: { type: DataTypes.STRING(30), allowNull: false, field: 'certificate_number' },
    issuedDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'issued_date' },
    validUntil: { type: DataTypes.DATEONLY, allowNull: false, field: 'valid_until' },
    balanceAtIssue: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'balance_at_issue' },
    purpose: { type: DataTypes.STRING(150), allowNull: true, field: 'purpose' },
    status: { type: DataTypes.ENUM('valid', 'expired', 'revoked'), allowNull: true, field: 'status' },
    issuedBy: { type: DataTypes.UUID, allowNull: true, field: 'issued_by' },
    revokedAt: { type: DataTypes.DATE, allowNull: true, field: 'revoked_at' },
    revokeReason: { type: DataTypes.TEXT, allowNull: true, field: 'revoke_reason' },
    documentId: { type: DataTypes.UUID, allowNull: true, field: 'document_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'clearance_certificates', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
