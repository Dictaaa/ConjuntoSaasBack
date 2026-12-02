'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: cities)
module.exports = (sequelize, DataTypes) => sequelize.define('City', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    departmentId: { type: DataTypes.UUID, allowNull: false, field: 'department_id' },
    code: { type: DataTypes.STRING(10), allowNull: false, field: 'code' },
    name: { type: DataTypes.STRING(120), allowNull: false, field: 'name' },
    latitude: { type: DataTypes.DECIMAL(9, 6), allowNull: true, field: 'latitude' },
    longitude: { type: DataTypes.DECIMAL(9, 6), allowNull: true, field: 'longitude' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'cities', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
