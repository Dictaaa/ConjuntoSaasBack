'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: visitor_parking_sessions)
module.exports = (sequelize, DataTypes) => sequelize.define('VisitorParkingSession', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    parkingSpaceId: { type: DataTypes.UUID, allowNull: true, field: 'parking_space_id' },
    visitId: { type: DataTypes.UUID, allowNull: true, field: 'visit_id' },
    plate: { type: DataTypes.STRING(15), allowNull: false, field: 'plate' },
    vehicleType: { type: DataTypes.ENUM('car', 'motorcycle', 'bicycle', 'truck', 'van', 'electric_scooter', 'other'), allowNull: true, field: 'vehicle_type' },
    enteredAt: { type: DataTypes.DATE, allowNull: true, field: 'entered_at' },
    exitedAt: { type: DataTypes.DATE, allowNull: true, field: 'exited_at' },
    feeAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'fee_amount' },
    registeredBy: { type: DataTypes.UUID, allowNull: true, field: 'registered_by' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'visitor_parking_sessions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
