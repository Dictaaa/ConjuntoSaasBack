'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: map_layers)
module.exports = (sequelize, DataTypes) => sequelize.define('MapLayer', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    buildingId: { type: DataTypes.UUID, allowNull: true, field: 'building_id' },
    floorId: { type: DataTypes.UUID, allowNull: true, field: 'floor_id' },
    name: { type: DataTypes.STRING(120), allowNull: false, field: 'name' },
    layerType: { type: DataTypes.STRING(20), allowNull: true, field: 'layer_type' },
    backgroundFileId: { type: DataTypes.UUID, allowNull: true, field: 'background_file_id' },
    canvasWidth: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'canvas_width' },
    canvasHeight: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'canvas_height' },
    metersPerUnit: { type: DataTypes.DECIMAL(10, 4), allowNull: true, field: 'meters_per_unit' },
    sortOrder: { type: DataTypes.SMALLINT, allowNull: true, field: 'sort_order' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'map_layers', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
