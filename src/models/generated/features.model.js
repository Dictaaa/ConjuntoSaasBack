'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: features)
module.exports = (sequelize, DataTypes) => sequelize.define('Feature', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    featureKey: { type: DataTypes.STRING(80), allowNull: false, field: 'feature_key' },
    name: { type: DataTypes.STRING(120), allowNull: false, field: 'name' },
    module: { type: DataTypes.STRING(50), allowNull: true, field: 'module' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'features', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
