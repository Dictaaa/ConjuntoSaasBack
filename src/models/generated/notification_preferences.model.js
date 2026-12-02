'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: notification_preferences)
module.exports = (sequelize, DataTypes) => sequelize.define('NotificationPreference', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
    complexId: { type: DataTypes.UUID, allowNull: true, field: 'complex_id' },
    notificationType: { type: DataTypes.ENUM('announcement', 'emergency', 'maintenance', 'payment_reminder', 'reservation', 'visitor', 'package', 'pqrs', 'expiration', 'assembly', 'system', 'other'), allowNull: false, field: 'notification_type' },
    channel: { type: DataTypes.ENUM('in_app', 'email', 'whatsapp', 'push', 'sms'), allowNull: false, field: 'channel' },
    isEnabled: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_enabled' },
    quietHoursStart: { type: DataTypes.TIME, allowNull: true, field: 'quiet_hours_start' },
    quietHoursEnd: { type: DataTypes.TIME, allowNull: true, field: 'quiet_hours_end' },
}, { tableName: 'notification_preferences', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
