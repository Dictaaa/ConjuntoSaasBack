'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: common_area_restrictions)
module.exports = (sequelize, DataTypes) => sequelize.define('CommonAreaRestriction', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    commonAreaId: { type: DataTypes.UUID, allowNull: false, field: 'common_area_id' },
    restrictionKey: { type: DataTypes.STRING(80), allowNull: false, field: 'restriction_key' },
    value: { type: DataTypes.JSONB, allowNull: true, field: 'value' },
    description: { type: DataTypes.STRING(255), allowNull: true, field: 'description' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'common_area_restrictions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
