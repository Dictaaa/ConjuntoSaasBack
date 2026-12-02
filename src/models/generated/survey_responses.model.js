'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: survey_responses)
module.exports = (sequelize, DataTypes) => sequelize.define('SurveyResponse', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    surveyId: { type: DataTypes.UUID, allowNull: false, field: 'survey_id' },
    respondentPersonId: { type: DataTypes.UUID, allowNull: true, field: 'respondent_person_id' },
    pqrsRequestId: { type: DataTypes.UUID, allowNull: true, field: 'pqrs_request_id' },
    submittedAt: { type: DataTypes.DATE, allowNull: true, field: 'submitted_at' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'survey_responses', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
