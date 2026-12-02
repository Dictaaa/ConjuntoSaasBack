'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: fee_concepts)
module.exports = (sequelize, DataTypes) => sequelize.define('FeeConcept', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    code: { type: DataTypes.STRING(30), allowNull: false, field: 'code' },
    name: { type: DataTypes.STRING(150), allowNull: false, field: 'name' },
    conceptType: { type: DataTypes.ENUM('ordinary_admin', 'extraordinary', 'parking', 'common_area', 'reservation', 'fine', 'late_interest', 'payment_agreement', 'utilities', 'damage', 'moving_fee', 'discount', 'adjustment', 'other'), allowNull: true, field: 'concept_type' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    calculationMethod: { type: DataTypes.ENUM('fixed', 'by_coefficient', 'by_area', 'by_unit_kind', 'manual'), allowNull: true, field: 'calculation_method' },
    defaultAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'default_amount' },
    isRecurring: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_recurring' },
    isTaxable: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_taxable' },
    taxRate: { type: DataTypes.DECIMAL(5, 2), allowNull: true, field: 'tax_rate' },
    accruesInterest: { type: DataTypes.BOOLEAN, allowNull: true, field: 'accrues_interest' },
    paymentPriority: { type: DataTypes.SMALLINT, allowNull: true, field: 'payment_priority' },
    incomeAccountId: { type: DataTypes.UUID, allowNull: true, field: 'income_account_id' },
    receivableAccountId: { type: DataTypes.UUID, allowNull: true, field: 'receivable_account_id' },
    sortOrder: { type: DataTypes.SMALLINT, allowNull: true, field: 'sort_order' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'fee_concepts', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
