'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: incidents)
module.exports = (sequelize, DataTypes) => sequelize.define('Incident', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    incidentNumber: { type: DataTypes.STRING(30), allowNull: false, field: 'incident_number' },
    incidentType: { type: DataTypes.ENUM('noise', 'pets', 'parking', 'property_damage', 'security', 'misconduct', 'violence', 'theft', 'fire_flood', 'other'), allowNull: true, field: 'incident_type' },
    severity: { type: DataTypes.ENUM('info', 'low', 'medium', 'high', 'critical'), allowNull: true, field: 'severity' },
    status: { type: DataTypes.ENUM('reported', 'under_review', 'in_process', 'resolved', 'escalated', 'archived'), allowNull: true, field: 'status' },
    occurredAt: { type: DataTypes.DATE, allowNull: true, field: 'occurred_at' },
    unitId: { type: DataTypes.UUID, allowNull: true, field: 'unit_id' },
    buildingId: { type: DataTypes.UUID, allowNull: true, field: 'building_id' },
    commonAreaId: { type: DataTypes.UUID, allowNull: true, field: 'common_area_id' },
    locationDescription: { type: DataTypes.STRING(255), allowNull: true, field: 'location_description' },
    reportedByPersonId: { type: DataTypes.UUID, allowNull: true, field: 'reported_by_person_id' },
    reportedByUserId: { type: DataTypes.UUID, allowNull: true, field: 'reported_by_user_id' },
    title: { type: DataTypes.STRING(200), allowNull: false, field: 'title' },
    description: { type: DataTypes.TEXT, allowNull: false, field: 'description' },
    resolution: { type: DataTypes.TEXT, allowNull: true, field: 'resolution' },
    resolvedAt: { type: DataTypes.DATE, allowNull: true, field: 'resolved_at' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'incidents', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
