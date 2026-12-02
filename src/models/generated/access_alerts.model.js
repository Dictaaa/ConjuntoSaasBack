'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: access_alerts)
module.exports = (sequelize, DataTypes) => sequelize.define('AccessAlert', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    alertType: { type: DataTypes.ENUM('unauthorized_visitor', 'blacklisted_visitor', 'expired_authorization', 'unregistered_vehicle', 'forced_entry', 'panic_button', 'tailgating', 'other'), allowNull: false, field: 'alert_type' },
    severity: { type: DataTypes.ENUM('info', 'low', 'medium', 'high', 'critical'), allowNull: true, field: 'severity' },
    status: { type: DataTypes.ENUM('open', 'acknowledged', 'resolved', 'dismissed'), allowNull: true, field: 'status' },
    accessPointId: { type: DataTypes.UUID, allowNull: true, field: 'access_point_id' },
    visitId: { type: DataTypes.UUID, allowNull: true, field: 'visit_id' },
    visitorId: { type: DataTypes.UUID, allowNull: true, field: 'visitor_id' },
    vehicleId: { type: DataTypes.UUID, allowNull: true, field: 'vehicle_id' },
    unitId: { type: DataTypes.UUID, allowNull: true, field: 'unit_id' },
    plate: { type: DataTypes.STRING(15), allowNull: true, field: 'plate' },
    message: { type: DataTypes.TEXT, allowNull: false, field: 'message' },
    triggeredAt: { type: DataTypes.DATE, allowNull: true, field: 'triggered_at' },
    acknowledgedBy: { type: DataTypes.UUID, allowNull: true, field: 'acknowledged_by' },
    acknowledgedAt: { type: DataTypes.DATE, allowNull: true, field: 'acknowledged_at' },
    resolvedBy: { type: DataTypes.UUID, allowNull: true, field: 'resolved_by' },
    resolvedAt: { type: DataTypes.DATE, allowNull: true, field: 'resolved_at' },
    resolutionNotes: { type: DataTypes.TEXT, allowNull: true, field: 'resolution_notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'access_alerts', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
