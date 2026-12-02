'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: buildings)
module.exports = (sequelize, DataTypes) => sequelize.define('Building', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    parentId: { type: DataTypes.UUID, allowNull: true, field: 'parent_id' },
    buildingType: { type: DataTypes.ENUM('sector', 'tower', 'block', 'building', 'house_cluster', 'commercial_center', 'parking_building', 'other'), allowNull: true, field: 'building_type' },
    code: { type: DataTypes.STRING(30), allowNull: false, field: 'code' },
    name: { type: DataTypes.STRING(150), allowNull: false, field: 'name' },
    floorsCount: { type: DataTypes.SMALLINT, allowNull: true, field: 'floors_count' },
    basementsCount: { type: DataTypes.SMALLINT, allowNull: true, field: 'basements_count' },
    hasElevator: { type: DataTypes.BOOLEAN, allowNull: true, field: 'has_elevator' },
    elevatorsCount: { type: DataTypes.SMALLINT, allowNull: true, field: 'elevators_count' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    sortOrder: { type: DataTypes.SMALLINT, allowNull: true, field: 'sort_order' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'buildings', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
