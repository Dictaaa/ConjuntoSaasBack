'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: parking_assignments)
module.exports = (sequelize, DataTypes) => sequelize.define('ParkingAssignment', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    parkingSpaceId: { type: DataTypes.UUID, allowNull: false, field: 'parking_space_id' },
    unitId: { type: DataTypes.UUID, allowNull: false, field: 'unit_id' },
    vehicleId: { type: DataTypes.UUID, allowNull: true, field: 'vehicle_id' },
    feeConceptId: { type: DataTypes.UUID, allowNull: true, field: 'fee_concept_id' },
    monthlyFee: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'monthly_fee' },
    startDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'start_date' },
    endDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'end_date' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'parking_assignments', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
