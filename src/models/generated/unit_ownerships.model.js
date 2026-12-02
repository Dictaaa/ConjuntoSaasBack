'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: unit_ownerships)
module.exports = (sequelize, DataTypes) => sequelize.define('UnitOwnership', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    unitId: { type: DataTypes.UUID, allowNull: false, field: 'unit_id' },
    personId: { type: DataTypes.UUID, allowNull: false, field: 'person_id' },
    ownershipPercentage: { type: DataTypes.DECIMAL(5, 2), allowNull: true, field: 'ownership_percentage' },
    isPrimary: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_primary' },
    startDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'start_date' },
    endDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'end_date' },
    acquisitionType: { type: DataTypes.STRING(40), allowNull: true, field: 'acquisition_type' },
    deedNumber: { type: DataTypes.STRING(60), allowNull: true, field: 'deed_number' },
    deedDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'deed_date' },
    notary: { type: DataTypes.STRING(100), allowNull: true, field: 'notary' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'unit_ownerships', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
