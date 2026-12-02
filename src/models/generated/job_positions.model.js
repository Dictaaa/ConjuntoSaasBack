'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: job_positions)
module.exports = (sequelize, DataTypes) => sequelize.define('JobPosition', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    code: { type: DataTypes.STRING(30), allowNull: false, field: 'code' },
    name: { type: DataTypes.STRING(120), allowNull: false, field: 'name' },
    category: { type: DataTypes.ENUM('security', 'cleaning', 'gardening', 'technical', 'administrative', 'maintenance', 'concierge', 'pool', 'other'), allowNull: true, field: 'category' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    baseSalary: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'base_salary' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'job_positions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
