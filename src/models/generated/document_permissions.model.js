'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: document_permissions)
module.exports = (sequelize, DataTypes) => sequelize.define('DocumentPermission', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    documentId: { type: DataTypes.UUID, allowNull: false, field: 'document_id' },
    roleId: { type: DataTypes.UUID, allowNull: true, field: 'role_id' },
    userId: { type: DataTypes.UUID, allowNull: true, field: 'user_id' },
    canView: { type: DataTypes.BOOLEAN, allowNull: true, field: 'can_view' },
    canDownload: { type: DataTypes.BOOLEAN, allowNull: true, field: 'can_download' },
    canEdit: { type: DataTypes.BOOLEAN, allowNull: true, field: 'can_edit' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'document_permissions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
