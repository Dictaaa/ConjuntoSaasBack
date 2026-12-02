'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: assembly_decisions)
module.exports = (sequelize, DataTypes) => sequelize.define('AssemblyDecision', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    assemblyId: { type: DataTypes.UUID, allowNull: false, field: 'assembly_id' },
    votingId: { type: DataTypes.UUID, allowNull: true, field: 'voting_id' },
    decisionNumber: { type: DataTypes.STRING(30), allowNull: true, field: 'decision_number' },
    title: { type: DataTypes.STRING(255), allowNull: false, field: 'title' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    responsiblePersonId: { type: DataTypes.UUID, allowNull: true, field: 'responsible_person_id' },
    responsibleUserId: { type: DataTypes.UUID, allowNull: true, field: 'responsible_user_id' },
    dueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_date' },
    status: { type: DataTypes.ENUM('pending', 'in_progress', 'completed', 'cancelled', 'overdue'), allowNull: true, field: 'status' },
    completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'assembly_decisions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
