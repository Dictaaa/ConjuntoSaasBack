'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: provider_services)
module.exports = (sequelize, DataTypes) => sequelize.define('ProviderService', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    providerId: { type: DataTypes.UUID, allowNull: false, field: 'provider_id' },
    name: { type: DataTypes.STRING(150), allowNull: false, field: 'name' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    basePrice: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'base_price' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'provider_services', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
