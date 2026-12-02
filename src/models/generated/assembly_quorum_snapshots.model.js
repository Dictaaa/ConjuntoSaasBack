'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: assembly_quorum_snapshots)
module.exports = (sequelize, DataTypes) => sequelize.define('AssemblyQuorumSnapshot', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    assemblyId: { type: DataTypes.UUID, allowNull: false, field: 'assembly_id' },
    takenAt: { type: DataTypes.DATE, allowNull: true, field: 'taken_at' },
    presentUnits: { type: DataTypes.INTEGER, allowNull: false, field: 'present_units' },
    presentCoefficient: { type: DataTypes.DECIMAL(12, 9), allowNull: false, field: 'present_coefficient' },
    quorumPct: { type: DataTypes.DECIMAL(7, 4), allowNull: false, field: 'quorum_pct' },
    quorumMet: { type: DataTypes.BOOLEAN, allowNull: false, field: 'quorum_met' },
}, { tableName: 'assembly_quorum_snapshots', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
