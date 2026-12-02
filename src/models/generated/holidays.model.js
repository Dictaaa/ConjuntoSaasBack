'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: holidays)
module.exports = (sequelize, DataTypes) => sequelize.define('Holiday', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    countryId: { type: DataTypes.UUID, allowNull: false, field: 'country_id' },
    holidayDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'holiday_date' },
    name: { type: DataTypes.STRING(120), allowNull: false, field: 'name' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'holidays', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
