'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: plan_features)
module.exports = (sequelize, DataTypes) => sequelize.define('PlanFeature', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    planId: { type: DataTypes.UUID, allowNull: false, field: 'plan_id' },
    featureId: { type: DataTypes.UUID, allowNull: false, field: 'feature_id' },
    isEnabled: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_enabled' },
    limitValue: { type: DataTypes.INTEGER, allowNull: true, field: 'limit_value' },
}, { tableName: 'plan_features', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
