'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: parking_spaces)
module.exports = (sequelize, DataTypes) => sequelize.define('ParkingSpace', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    buildingId: { type: DataTypes.UUID, allowNull: true, field: 'building_id' },
    ownerUnitId: { type: DataTypes.UUID, allowNull: true, field: 'owner_unit_id' },
    code: { type: DataTypes.STRING(30), allowNull: false, field: 'code' },
    kind: { type: DataTypes.ENUM('resident', 'visitor', 'disabled', 'motorcycle', 'bicycle', 'loading', 'commercial', 'other'), allowNull: true, field: 'kind' },
    ownership: { type: DataTypes.ENUM('private_property', 'common_assigned', 'common_visitor', 'rented', 'other'), allowNull: true, field: 'ownership' },
    levelLabel: { type: DataTypes.STRING(30), allowNull: true, field: 'level_label' },
    locationDescription: { type: DataTypes.STRING(255), allowNull: true, field: 'location_description' },
    isCovered: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_covered' },
    hasEvCharger: { type: DataTypes.BOOLEAN, allowNull: true, field: 'has_ev_charger' },
    areaM2: { type: DataTypes.DECIMAL(8, 2), allowNull: true, field: 'area_m2' },
    realEstateRegistration: { type: DataTypes.STRING(50), allowNull: true, field: 'real_estate_registration' },
    coefficient: { type: DataTypes.DECIMAL(12, 9), allowNull: true, field: 'coefficient' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'parking_spaces', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
