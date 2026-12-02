'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: roles)
module.exports = (sequelize, DataTypes) => sequelize.define('Role', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    companyId: { type: DataTypes.UUID, allowNull: true, field: 'company_id' },
    complexId: { type: DataTypes.UUID, allowNull: true, field: 'complex_id' },
    scope: { type: DataTypes.ENUM('platform', 'company', 'complex'), allowNull: false, field: 'scope' },
    code: { type: DataTypes.STRING(60), allowNull: false, field: 'code' },
    name: { type: DataTypes.STRING(120), allowNull: false, field: 'name' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    isSystem: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_system' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'roles', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
