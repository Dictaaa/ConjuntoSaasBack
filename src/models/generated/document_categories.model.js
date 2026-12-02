'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: document_categories)
module.exports = (sequelize, DataTypes) => sequelize.define('DocumentCategory', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    parentId: { type: DataTypes.UUID, allowNull: true, field: 'parent_id' },
    code: { type: DataTypes.STRING(40), allowNull: false, field: 'code' },
    name: { type: DataTypes.STRING(150), allowNull: false, field: 'name' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    retentionYears: { type: DataTypes.SMALLINT, allowNull: true, field: 'retention_years' },
    defaultVisibility: { type: DataTypes.ENUM('all_residents', 'owners_only', 'council', 'admin_only', 'restricted'), allowNull: true, field: 'default_visibility' },
    sortOrder: { type: DataTypes.SMALLINT, allowNull: true, field: 'sort_order' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'document_categories', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
