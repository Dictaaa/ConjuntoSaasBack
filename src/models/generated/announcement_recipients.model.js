'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: announcement_recipients)
module.exports = (sequelize, DataTypes) => sequelize.define('AnnouncementRecipient', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    announcementId: { type: DataTypes.UUID, allowNull: false, field: 'announcement_id' },
    personId: { type: DataTypes.UUID, allowNull: false, field: 'person_id' },
    deliveredAt: { type: DataTypes.DATE, allowNull: true, field: 'delivered_at' },
    readAt: { type: DataTypes.DATE, allowNull: true, field: 'read_at' },
    readConfirmedAt: { type: DataTypes.DATE, allowNull: true, field: 'read_confirmed_at' },
}, { tableName: 'announcement_recipients', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
