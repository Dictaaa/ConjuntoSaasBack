'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: memberships)
module.exports = (sequelize, DataTypes) => sequelize.define('Membership', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
    roleId: { type: DataTypes.UUID, allowNull: false, field: 'role_id' },
    companyId: { type: DataTypes.UUID, allowNull: true, field: 'company_id' },
    complexId: { type: DataTypes.UUID, allowNull: true, field: 'complex_id' },
    personId: { type: DataTypes.UUID, allowNull: true, field: 'person_id' },
    status: { type: DataTypes.ENUM('invited', 'active', 'suspended', 'revoked', 'expired'), allowNull: true, field: 'status' },
    isDefault: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_default' },
    validFrom: { type: DataTypes.DATE, allowNull: true, field: 'valid_from' },
    validUntil: { type: DataTypes.DATE, allowNull: true, field: 'valid_until' },
    invitedBy: { type: DataTypes.UUID, allowNull: true, field: 'invited_by' },
    invitedAt: { type: DataTypes.DATE, allowNull: true, field: 'invited_at' },
    acceptedAt: { type: DataTypes.DATE, allowNull: true, field: 'accepted_at' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'memberships', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
