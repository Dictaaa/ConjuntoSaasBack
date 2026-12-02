'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: announcement_targets)
module.exports = (sequelize, DataTypes) => sequelize.define('AnnouncementTarget', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    announcementId: { type: DataTypes.UUID, allowNull: false, field: 'announcement_id' },
    targetType: { type: DataTypes.ENUM('all', 'building', 'floor', 'unit', 'role', 'custom'), allowNull: false, field: 'target_type' },
    buildingId: { type: DataTypes.UUID, allowNull: true, field: 'building_id' },
    floorId: { type: DataTypes.UUID, allowNull: true, field: 'floor_id' },
    unitId: { type: DataTypes.UUID, allowNull: true, field: 'unit_id' },
    roleId: { type: DataTypes.UUID, allowNull: true, field: 'role_id' },
    personId: { type: DataTypes.UUID, allowNull: true, field: 'person_id' },
}, { tableName: 'announcement_targets', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
