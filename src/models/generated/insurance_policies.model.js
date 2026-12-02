'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: insurance_policies)
module.exports = (sequelize, DataTypes) => sequelize.define('InsurancePolicy', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    insurerProviderId: { type: DataTypes.UUID, allowNull: true, field: 'insurer_provider_id' },
    contractId: { type: DataTypes.UUID, allowNull: true, field: 'contract_id' },
    policyNumber: { type: DataTypes.STRING(60), allowNull: false, field: 'policy_number' },
    policyType: { type: DataTypes.ENUM('common_areas', 'civil_liability', 'fire', 'all_risk', 'fidelity', 'contractor_guarantee', 'other'), allowNull: true, field: 'policy_type' },
    coverageDescription: { type: DataTypes.TEXT, allowNull: true, field: 'coverage_description' },
    insuredValue: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'insured_value' },
    premiumAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'premium_amount' },
    deductible: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'deductible' },
    startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
    endDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'end_date' },
    status: { type: DataTypes.ENUM('active', 'expired', 'cancelled'), allowNull: true, field: 'status' },
    documentId: { type: DataTypes.UUID, allowNull: true, field: 'document_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'insurance_policies', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
