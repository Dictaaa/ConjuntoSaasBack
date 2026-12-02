'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: document_versions)
module.exports = (sequelize, DataTypes) => sequelize.define('DocumentVersion', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    documentId: { type: DataTypes.UUID, allowNull: false, field: 'document_id' },
    versionNumber: { type: DataTypes.INTEGER, allowNull: false, field: 'version_number' },
    fileId: { type: DataTypes.UUID, allowNull: false, field: 'file_id' },
    changeNotes: { type: DataTypes.TEXT, allowNull: true, field: 'change_notes' },
    isCurrent: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_current' },
    uploadedBy: { type: DataTypes.UUID, allowNull: true, field: 'uploaded_by' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'document_versions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
