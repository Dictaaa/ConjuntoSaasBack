'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: departments)
module.exports = (sequelize, DataTypes) => sequelize.define('Department', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    countryId: { type: DataTypes.UUID, allowNull: false, field: 'country_id' },
    code: { type: DataTypes.STRING(10), allowNull: false, field: 'code' },
    name: { type: DataTypes.STRING(120), allowNull: false, field: 'name' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'departments', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
