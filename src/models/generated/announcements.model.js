'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: announcements)
module.exports = (sequelize, DataTypes) => sequelize.define('Announcement', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    title: { type: DataTypes.STRING(255), allowNull: false, field: 'title' },
    body: { type: DataTypes.TEXT, allowNull: false, field: 'body' },
    announcementType: { type: DataTypes.ENUM('general', 'emergency', 'maintenance', 'payment_reminder', 'meeting', 'event', 'regulation', 'security', 'other'), allowNull: true, field: 'announcement_type' },
    priority: { type: DataTypes.ENUM('low', 'medium', 'high', 'urgent', 'emergency'), allowNull: true, field: 'priority' },
    audienceType: { type: DataTypes.ENUM('all', 'building', 'floor', 'unit', 'role', 'custom'), allowNull: true, field: 'audience_type' },
    status: { type: DataTypes.ENUM('draft', 'scheduled', 'published', 'archived'), allowNull: true, field: 'status' },
    isPinned: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_pinned' },
    requiresReadConfirmation: { type: DataTypes.BOOLEAN, allowNull: true, field: 'requires_read_confirmation' },
    sendInApp: { type: DataTypes.BOOLEAN, allowNull: true, field: 'send_in_app' },
    sendEmail: { type: DataTypes.BOOLEAN, allowNull: true, field: 'send_email' },
    sendWhatsapp: { type: DataTypes.BOOLEAN, allowNull: true, field: 'send_whatsapp' },
    sendPush: { type: DataTypes.BOOLEAN, allowNull: true, field: 'send_push' },
    scheduledFor: { type: DataTypes.DATE, allowNull: true, field: 'scheduled_for' },
    publishedAt: { type: DataTypes.DATE, allowNull: true, field: 'published_at' },
    expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
    publishedBy: { type: DataTypes.UUID, allowNull: true, field: 'published_by' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'announcements', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
