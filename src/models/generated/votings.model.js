'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: votings)
module.exports = (sequelize, DataTypes) => sequelize.define('Voting', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    assemblyId: { type: DataTypes.UUID, allowNull: false, field: 'assembly_id' },
    agendaItemId: { type: DataTypes.UUID, allowNull: true, field: 'agenda_item_id' },
    title: { type: DataTypes.STRING(255), allowNull: false, field: 'title' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    votingType: { type: DataTypes.ENUM('simple_majority', 'qualified_70', 'unanimity', 'coefficient_majority', 'election', 'informative'), allowNull: true, field: 'voting_type' },
    voteBasis: { type: DataTypes.ENUM('coefficient', 'unit', 'person'), allowNull: true, field: 'vote_basis' },
    requiredMajorityPct: { type: DataTypes.DECIMAL(7, 4), allowNull: true, field: 'required_majority_pct' },
    legalBasis: { type: DataTypes.STRING(255), allowNull: true, field: 'legal_basis' },
    isSecret: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_secret' },
    status: { type: DataTypes.ENUM('draft', 'open', 'closed', 'cancelled'), allowNull: true, field: 'status' },
    openedAt: { type: DataTypes.DATE, allowNull: true, field: 'opened_at' },
    closedAt: { type: DataTypes.DATE, allowNull: true, field: 'closed_at' },
    result: { type: DataTypes.ENUM('pending', 'approved', 'rejected', 'tie', 'no_quorum'), allowNull: true, field: 'result' },
    totalVotesCast: { type: DataTypes.INTEGER, allowNull: true, field: 'total_votes_cast' },
    totalCoefficientCast: { type: DataTypes.DECIMAL(12, 9), allowNull: true, field: 'total_coefficient_cast' },
    resultNotes: { type: DataTypes.TEXT, allowNull: true, field: 'result_notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'votings', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
