'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: provider_contacts)
module.exports = (sequelize, DataTypes) => sequelize.define('ProviderContact', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    providerId: { type: DataTypes.UUID, allowNull: false, field: 'provider_id' },
    fullName: { type: DataTypes.STRING(150), allowNull: false, field: 'full_name' },
    jobTitle: { type: DataTypes.STRING(100), allowNull: true, field: 'job_title' },
    phone: { type: DataTypes.STRING(30), allowNull: true, field: 'phone' },
    email: { type: DataTypes.CITEXT, allowNull: true, field: 'email' },
    isPrimary: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_primary' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'provider_contacts', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
