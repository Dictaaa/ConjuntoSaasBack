'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: plans)
module.exports = (sequelize, DataTypes) => sequelize.define('Plan', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    code: { type: DataTypes.STRING(40), allowNull: false, field: 'code' },
    name: { type: DataTypes.STRING(100), allowNull: false, field: 'name' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    priceMonthly: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'price_monthly' },
    priceAnnual: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'price_annual' },
    currency: { type: DataTypes.CHAR(3), allowNull: true, field: 'currency' },
    maxComplexes: { type: DataTypes.INTEGER, allowNull: true, field: 'max_complexes' },
    maxUnits: { type: DataTypes.INTEGER, allowNull: true, field: 'max_units' },
    maxUsers: { type: DataTypes.INTEGER, allowNull: true, field: 'max_users' },
    maxStorageMb: { type: DataTypes.INTEGER, allowNull: true, field: 'max_storage_mb' },
    trialDays: { type: DataTypes.SMALLINT, allowNull: true, field: 'trial_days' },
    isPublic: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_public' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    sortOrder: { type: DataTypes.SMALLINT, allowNull: true, field: 'sort_order' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'plans', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
