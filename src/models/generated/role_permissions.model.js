'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: role_permissions)
module.exports = (sequelize, DataTypes) => sequelize.define('RolePermission', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    roleId: { type: DataTypes.UUID, allowNull: false, field: 'role_id' },
    permissionId: { type: DataTypes.UUID, allowNull: false, field: 'permission_id' },
}, { tableName: 'role_permissions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
