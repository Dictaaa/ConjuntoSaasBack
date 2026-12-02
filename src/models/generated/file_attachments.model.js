'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: file_attachments)
module.exports = (sequelize, DataTypes) => sequelize.define('FileAttachment', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    fileId: { type: DataTypes.UUID, allowNull: false, field: 'file_id' },
    entityType: { type: DataTypes.STRING(60), allowNull: false, field: 'entity_type' },
    entityId: { type: DataTypes.UUID, allowNull: false, field: 'entity_id' },
    kind: { type: DataTypes.ENUM('photo', 'document', 'evidence', 'signature', 'other'), allowNull: true, field: 'kind' },
    caption: { type: DataTypes.STRING(255), allowNull: true, field: 'caption' },
    sortOrder: { type: DataTypes.SMALLINT, allowNull: true, field: 'sort_order' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'file_attachments', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
