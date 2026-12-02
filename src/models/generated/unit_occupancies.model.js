'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: unit_occupancies)
module.exports = (sequelize, DataTypes) => sequelize.define('UnitOccupancy', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    unitId: { type: DataTypes.UUID, allowNull: false, field: 'unit_id' },
    personId: { type: DataTypes.UUID, allowNull: false, field: 'person_id' },
    residentType: { type: DataTypes.ENUM('owner', 'tenant', 'family_member', 'authorized_occupant', 'domestic_worker', 'other'), allowNull: true, field: 'resident_type' },
    leaseId: { type: DataTypes.UUID, allowNull: true, field: 'lease_id' },
    startDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'start_date' },
    endDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'end_date' },
    isPrimaryContact: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_primary_contact' },
    canAuthorizeVisits: { type: DataTypes.BOOLEAN, allowNull: true, field: 'can_authorize_visits' },
    canMakeReservations: { type: DataTypes.BOOLEAN, allowNull: true, field: 'can_make_reservations' },
    canReceivePackages: { type: DataTypes.BOOLEAN, allowNull: true, field: 'can_receive_packages' },
    receivesNotifications: { type: DataTypes.BOOLEAN, allowNull: true, field: 'receives_notifications' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'unit_occupancies', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
