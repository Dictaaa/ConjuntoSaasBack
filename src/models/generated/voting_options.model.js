'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: voting_options)
module.exports = (sequelize, DataTypes) => sequelize.define('VotingOption', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    votingId: { type: DataTypes.UUID, allowNull: false, field: 'voting_id' },
    label: { type: DataTypes.STRING(200), allowNull: false, field: 'label' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    candidatePersonId: { type: DataTypes.UUID, allowNull: true, field: 'candidate_person_id' },
    optionKind: { type: DataTypes.STRING(12), allowNull: true, field: 'option_kind' },
    sortOrder: { type: DataTypes.SMALLINT, allowNull: true, field: 'sort_order' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'voting_options', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
