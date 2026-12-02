'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: pqrs_status_history)
module.exports = (sequelize, DataTypes) => sequelize.define('PqrsStatusHistory', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    requestId: { type: DataTypes.UUID, allowNull: false, field: 'request_id' },
    fromStatus: { type: DataTypes.ENUM('new', 'in_review', 'in_progress', 'waiting_requester', 'resolved', 'closed', 'rejected', 'reopened', 'escalated'), allowNull: true, field: 'from_status' },
    toStatus: { type: DataTypes.ENUM('new', 'in_review', 'in_progress', 'waiting_requester', 'resolved', 'closed', 'rejected', 'reopened', 'escalated'), allowNull: false, field: 'to_status' },
    changedBy: { type: DataTypes.UUID, allowNull: true, field: 'changed_by' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    changedAt: { type: DataTypes.DATE, allowNull: true, field: 'changed_at' },
}, { tableName: 'pqrs_status_history', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
