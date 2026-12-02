'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: usury_rates)
module.exports = (sequelize, DataTypes) => sequelize.define('UsuryRate', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    validFrom: { type: DataTypes.DATEONLY, allowNull: false, field: 'valid_from' },
    validTo: { type: DataTypes.DATEONLY, allowNull: false, field: 'valid_to' },
    annualEffectiveRate: { type: DataTypes.DECIMAL(8, 4), allowNull: false, field: 'annual_effective_rate' },
    rateType: { type: DataTypes.STRING(40), allowNull: true, field: 'rate_type' },
    resolution: { type: DataTypes.STRING(100), allowNull: true, field: 'resolution' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'usury_rates', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
