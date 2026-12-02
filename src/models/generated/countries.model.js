'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: countries)
module.exports = (sequelize, DataTypes) => sequelize.define('Country', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    iso2: { type: DataTypes.CHAR(2), allowNull: false, field: 'iso2' },
    iso3: { type: DataTypes.CHAR(3), allowNull: false, field: 'iso3' },
    name: { type: DataTypes.STRING(100), allowNull: false, field: 'name' },
    phoneCode: { type: DataTypes.STRING(8), allowNull: true, field: 'phone_code' },
    currencyCode: { type: DataTypes.CHAR(3), allowNull: true, field: 'currency_code' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'countries', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
