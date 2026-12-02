'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: document_links)
module.exports = (sequelize, DataTypes) => sequelize.define('DocumentLink', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    documentId: { type: DataTypes.UUID, allowNull: false, field: 'document_id' },
    entityType: { type: DataTypes.STRING(60), allowNull: false, field: 'entity_type' },
    entityId: { type: DataTypes.UUID, allowNull: false, field: 'entity_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'document_links', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
