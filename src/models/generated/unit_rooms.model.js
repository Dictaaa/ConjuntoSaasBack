'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: unit_rooms)
module.exports = (sequelize, DataTypes) => sequelize.define('UnitRoom', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    unitId: { type: DataTypes.UUID, allowNull: false, field: 'unit_id' },
    roomType: { type: DataTypes.ENUM('bedroom', 'bathroom', 'living_room', 'kitchen', 'balcony', 'study', 'storage', 'laundry', 'terrace', 'other'), allowNull: false, field: 'room_type' },
    name: { type: DataTypes.STRING(100), allowNull: true, field: 'name' },
    areaM2: { type: DataTypes.DECIMAL(8, 2), allowNull: true, field: 'area_m2' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'unit_rooms', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
