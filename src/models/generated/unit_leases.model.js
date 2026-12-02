'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: unit_leases)
module.exports = (sequelize, DataTypes) => sequelize.define('UnitLease', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    unitId: { type: DataTypes.UUID, allowNull: false, field: 'unit_id' },
    landlordPersonId: { type: DataTypes.UUID, allowNull: true, field: 'landlord_person_id' },
    tenantPersonId: { type: DataTypes.UUID, allowNull: false, field: 'tenant_person_id' },
    guarantorPersonId: { type: DataTypes.UUID, allowNull: true, field: 'guarantor_person_id' },
    startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
    endDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'end_date' },
    monthlyRent: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'monthly_rent' },
    depositAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'deposit_amount' },
    status: { type: DataTypes.ENUM('draft', 'active', 'expired', 'terminated', 'renewed'), allowNull: true, field: 'status' },
    contractDocumentId: { type: DataTypes.UUID, allowNull: true, field: 'contract_document_id' },
    administrationNotifiedAt: { type: DataTypes.DATE, allowNull: true, field: 'administration_notified_at' },
    terminatedAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'terminated_at' },
    terminationReason: { type: DataTypes.TEXT, allowNull: true, field: 'termination_reason' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'unit_leases', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
