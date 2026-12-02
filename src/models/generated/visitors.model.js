'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: visitors)
module.exports = (sequelize, DataTypes) => sequelize.define('Visitor', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    documentType: { type: DataTypes.ENUM('CC', 'CE', 'NIT', 'PA', 'TI', 'RC', 'PEP', 'PPT', 'NUIP', 'OTHER'), allowNull: true, field: 'document_type' },
    documentNumber: { type: DataTypes.STRING(30), allowNull: false, field: 'document_number' },
    fullName: { type: DataTypes.STRING(200), allowNull: false, field: 'full_name' },
    phone: { type: DataTypes.STRING(30), allowNull: true, field: 'phone' },
    email: { type: DataTypes.CITEXT, allowNull: true, field: 'email' },
    companyName: { type: DataTypes.STRING(150), allowNull: true, field: 'company_name' },
    photoUrl: { type: DataTypes.TEXT, allowNull: true, field: 'photo_url' },
    visitCount: { type: DataTypes.INTEGER, allowNull: true, field: 'visit_count' },
    lastVisitAt: { type: DataTypes.DATE, allowNull: true, field: 'last_visit_at' },
    isBlocked: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_blocked' },
    blockedReason: { type: DataTypes.TEXT, allowNull: true, field: 'blocked_reason' },
    blockedUntil: { type: DataTypes.DATEONLY, allowNull: true, field: 'blocked_until' },
    blockedBy: { type: DataTypes.UUID, allowNull: true, field: 'blocked_by' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'visitors', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
