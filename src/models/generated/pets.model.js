'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: pets)
module.exports = (sequelize, DataTypes) => sequelize.define('Pet', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    unitId: { type: DataTypes.UUID, allowNull: false, field: 'unit_id' },
    ownerPersonId: { type: DataTypes.UUID, allowNull: true, field: 'owner_person_id' },
    name: { type: DataTypes.STRING(80), allowNull: false, field: 'name' },
    species: { type: DataTypes.ENUM('dog', 'cat', 'bird', 'fish', 'rodent', 'reptile', 'other'), allowNull: true, field: 'species' },
    breed: { type: DataTypes.STRING(80), allowNull: true, field: 'breed' },
    color: { type: DataTypes.STRING(60), allowNull: true, field: 'color' },
    sex: { type: DataTypes.STRING(10), allowNull: true, field: 'sex' },
    birthDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'birth_date' },
    weightKg: { type: DataTypes.DECIMAL(6, 2), allowNull: true, field: 'weight_kg' },
    microchipNumber: { type: DataTypes.STRING(40), allowNull: true, field: 'microchip_number' },
    isPotentiallyDangerous: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_potentially_dangerous' },
    isSterilized: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_sterilized' },
    photoUrl: { type: DataTypes.TEXT, allowNull: true, field: 'photo_url' },
    registeredOn: { type: DataTypes.DATEONLY, allowNull: true, field: 'registered_on' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'pets', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
