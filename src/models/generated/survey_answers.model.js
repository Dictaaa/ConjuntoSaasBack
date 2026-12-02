'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: survey_answers)
module.exports = (sequelize, DataTypes) => sequelize.define('SurveyAnswer', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    responseId: { type: DataTypes.UUID, allowNull: false, field: 'response_id' },
    questionId: { type: DataTypes.UUID, allowNull: false, field: 'question_id' },
    answerText: { type: DataTypes.TEXT, allowNull: true, field: 'answer_text' },
    answerNumber: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'answer_number' },
    answerOptions: { type: DataTypes.JSONB, allowNull: true, field: 'answer_options' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'survey_answers', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
