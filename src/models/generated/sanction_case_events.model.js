'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: sanction_case_events)
module.exports = (sequelize, DataTypes) => sequelize.define('SanctionCaseEvent', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    caseId: { type: DataTypes.UUID, allowNull: false, field: 'case_id' },
    eventType: { type: DataTypes.ENUM('notification', 'defense_submitted', 'evidence', 'hearing', 'decision', 'appeal', 'payment', 'closure', 'other'), allowNull: false, field: 'event_type' },
    eventAt: { type: DataTypes.DATE, allowNull: true, field: 'event_at' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    createdByUserId: { type: DataTypes.UUID, allowNull: true, field: 'created_by_user_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'sanction_case_events', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
