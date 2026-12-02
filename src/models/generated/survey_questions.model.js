'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: survey_questions)
module.exports = (sequelize, DataTypes) => sequelize.define('SurveyQuestion', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    surveyId: { type: DataTypes.UUID, allowNull: false, field: 'survey_id' },
    questionText: { type: DataTypes.STRING(500), allowNull: false, field: 'question_text' },
    questionType: { type: DataTypes.ENUM('rating', 'text', 'single_choice', 'multiple_choice', 'yes_no', 'number'), allowNull: true, field: 'question_type' },
    options: { type: DataTypes.JSONB, allowNull: true, field: 'options' },
    isRequired: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_required' },
    sortOrder: { type: DataTypes.SMALLINT, allowNull: true, field: 'sort_order' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'survey_questions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
