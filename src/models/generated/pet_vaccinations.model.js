'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: pet_vaccinations)
module.exports = (sequelize, DataTypes) => sequelize.define('PetVaccination', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    petId: { type: DataTypes.UUID, allowNull: false, field: 'pet_id' },
    vaccineName: { type: DataTypes.STRING(100), allowNull: false, field: 'vaccine_name' },
    appliedOn: { type: DataTypes.DATEONLY, allowNull: false, field: 'applied_on' },
    validUntil: { type: DataTypes.DATEONLY, allowNull: true, field: 'valid_until' },
    veterinarian: { type: DataTypes.STRING(150), allowNull: true, field: 'veterinarian' },
    documentId: { type: DataTypes.UUID, allowNull: true, field: 'document_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'pet_vaccinations', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
