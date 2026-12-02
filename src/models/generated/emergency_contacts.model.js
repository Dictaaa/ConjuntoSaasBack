'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: emergency_contacts)
module.exports = (sequelize, DataTypes) => sequelize.define('EmergencyContact', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    personId: { type: DataTypes.UUID, allowNull: false, field: 'person_id' },
    fullName: { type: DataTypes.STRING(200), allowNull: false, field: 'full_name' },
    relationship: { type: DataTypes.STRING(60), allowNull: true, field: 'relationship' },
    phone: { type: DataTypes.STRING(30), allowNull: false, field: 'phone' },
    altPhone: { type: DataTypes.STRING(30), allowNull: true, field: 'alt_phone' },
    email: { type: DataTypes.CITEXT, allowNull: true, field: 'email' },
    priority: { type: DataTypes.SMALLINT, allowNull: true, field: 'priority' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'emergency_contacts', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
