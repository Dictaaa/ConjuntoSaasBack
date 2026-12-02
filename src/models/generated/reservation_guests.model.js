'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: reservation_guests)
module.exports = (sequelize, DataTypes) => sequelize.define('ReservationGuest', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    reservationId: { type: DataTypes.UUID, allowNull: false, field: 'reservation_id' },
    fullName: { type: DataTypes.STRING(200), allowNull: false, field: 'full_name' },
    documentType: { type: DataTypes.ENUM('CC', 'CE', 'NIT', 'PA', 'TI', 'RC', 'PEP', 'PPT', 'NUIP', 'OTHER'), allowNull: true, field: 'document_type' },
    documentNumber: { type: DataTypes.STRING(30), allowNull: true, field: 'document_number' },
    checkedInAt: { type: DataTypes.DATE, allowNull: true, field: 'checked_in_at' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'reservation_guests', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
