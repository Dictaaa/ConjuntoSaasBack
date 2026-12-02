'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: pqrs_responses)
module.exports = (sequelize, DataTypes) => sequelize.define('PqrsResponse', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    requestId: { type: DataTypes.UUID, allowNull: false, field: 'request_id' },
    respondedBy: { type: DataTypes.UUID, allowNull: true, field: 'responded_by' },
    responseText: { type: DataTypes.TEXT, allowNull: false, field: 'response_text' },
    channel: { type: DataTypes.ENUM('app', 'web', 'email', 'phone', 'in_person', 'whatsapp', 'other'), allowNull: true, field: 'channel' },
    isFinal: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_final' },
    sentAt: { type: DataTypes.DATE, allowNull: true, field: 'sent_at' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'pqrs_responses', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
