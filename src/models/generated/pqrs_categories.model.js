'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: pqrs_categories)
module.exports = (sequelize, DataTypes) => sequelize.define('PqrsCategory', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    parentId: { type: DataTypes.UUID, allowNull: true, field: 'parent_id' },
    code: { type: DataTypes.STRING(30), allowNull: false, field: 'code' },
    name: { type: DataTypes.STRING(150), allowNull: false, field: 'name' },
    defaultSlaHours: { type: DataTypes.INTEGER, allowNull: true, field: 'default_sla_hours' },
    defaultAssigneeUserId: { type: DataTypes.UUID, allowNull: true, field: 'default_assignee_user_id' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'pqrs_categories', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
