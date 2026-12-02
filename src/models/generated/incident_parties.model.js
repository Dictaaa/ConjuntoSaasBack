'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: incident_parties)
module.exports = (sequelize, DataTypes) => sequelize.define('IncidentParty', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    incidentId: { type: DataTypes.UUID, allowNull: false, field: 'incident_id' },
    personId: { type: DataTypes.UUID, allowNull: true, field: 'person_id' },
    unitId: { type: DataTypes.UUID, allowNull: true, field: 'unit_id' },
    fullName: { type: DataTypes.STRING(200), allowNull: true, field: 'full_name' },
    role: { type: DataTypes.ENUM('reporter', 'offender', 'victim', 'witness', 'other'), allowNull: false, field: 'role' },
    statement: { type: DataTypes.TEXT, allowNull: true, field: 'statement' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'incident_parties', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
