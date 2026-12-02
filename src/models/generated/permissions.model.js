'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: permissions)
module.exports = (sequelize, DataTypes) => sequelize.define('Permission', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    code: { type: DataTypes.STRING(100), allowNull: false, field: 'code' },
    module: { type: DataTypes.STRING(50), allowNull: false, field: 'module' },
    action: { type: DataTypes.STRING(40), allowNull: false, field: 'action' },
    description: { type: DataTypes.STRING(255), allowNull: true, field: 'description' },
}, { tableName: 'permissions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
