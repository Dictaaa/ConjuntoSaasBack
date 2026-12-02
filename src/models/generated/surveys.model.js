'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: surveys)
module.exports = (sequelize, DataTypes) => sequelize.define('Survey', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    title: { type: DataTypes.STRING(200), allowNull: false, field: 'title' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    surveyType: { type: DataTypes.ENUM('pqrs_satisfaction', 'general', 'assembly', 'service_quality'), allowNull: true, field: 'survey_type' },
    status: { type: DataTypes.ENUM('draft', 'active', 'closed'), allowNull: true, field: 'status' },
    isAnonymous: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_anonymous' },
    startsAt: { type: DataTypes.DATE, allowNull: true, field: 'starts_at' },
    endsAt: { type: DataTypes.DATE, allowNull: true, field: 'ends_at' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'surveys', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
