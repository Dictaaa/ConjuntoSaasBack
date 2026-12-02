'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: notification_templates)
module.exports = (sequelize, DataTypes) => sequelize.define('NotificationTemplate', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: true, field: 'complex_id' },
    code: { type: DataTypes.STRING(80), allowNull: false, field: 'code' },
    channel: { type: DataTypes.ENUM('in_app', 'email', 'whatsapp', 'push', 'sms'), allowNull: false, field: 'channel' },
    language: { type: DataTypes.STRING(5), allowNull: true, field: 'language' },
    subject: { type: DataTypes.STRING(255), allowNull: true, field: 'subject' },
    body: { type: DataTypes.TEXT, allowNull: false, field: 'body' },
    variables: { type: DataTypes.JSONB, allowNull: true, field: 'variables' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'notification_templates', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
