'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: assembly_decision_followups)
module.exports = (sequelize, DataTypes) => sequelize.define('AssemblyDecisionFollowup', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    decisionId: { type: DataTypes.UUID, allowNull: false, field: 'decision_id' },
    note: { type: DataTypes.TEXT, allowNull: false, field: 'note' },
    progressPct: { type: DataTypes.SMALLINT, allowNull: true, field: 'progress_pct' },
    reportedBy: { type: DataTypes.UUID, allowNull: true, field: 'reported_by' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'assembly_decision_followups', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
