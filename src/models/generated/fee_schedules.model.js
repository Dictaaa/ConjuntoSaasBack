'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: fee_schedules)
module.exports = (sequelize, DataTypes) => sequelize.define('FeeSchedule', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    feeConceptId: { type: DataTypes.UUID, allowNull: false, field: 'fee_concept_id' },
    name: { type: DataTypes.STRING(150), allowNull: false, field: 'name' },
    unitKind: { type: DataTypes.ENUM('apartment', 'house', 'commercial_space', 'office', 'penthouse', 'studio', 'other'), allowNull: true, field: 'unit_kind' },
    buildingId: { type: DataTypes.UUID, allowNull: true, field: 'building_id' },
    validFrom: { type: DataTypes.DATEONLY, allowNull: false, field: 'valid_from' },
    validTo: { type: DataTypes.DATEONLY, allowNull: true, field: 'valid_to' },
    amount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'amount' },
    totalAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'total_amount' },
    amountPerM2: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'amount_per_m2' },
    installmentsCount: { type: DataTypes.SMALLINT, allowNull: true, field: 'installments_count' },
    approvedInAssemblyId: { type: DataTypes.UUID, allowNull: true, field: 'approved_in_assembly_id' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'fee_schedules', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
