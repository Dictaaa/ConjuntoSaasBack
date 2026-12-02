'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: complex_policies)
module.exports = (sequelize, DataTypes) => sequelize.define('ComplexPolicy', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    policyKey: { type: DataTypes.STRING(100), allowNull: false, field: 'policy_key' },
    value: { type: DataTypes.JSONB, allowNull: false, field: 'value' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'complex_policies', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
