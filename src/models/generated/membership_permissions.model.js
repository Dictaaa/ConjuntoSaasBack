'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: membership_permissions)
module.exports = (sequelize, DataTypes) => sequelize.define('MembershipPermission', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    membershipId: { type: DataTypes.UUID, allowNull: false, field: 'membership_id' },
    permissionId: { type: DataTypes.UUID, allowNull: false, field: 'permission_id' },
    isGranted: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_granted' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'membership_permissions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
