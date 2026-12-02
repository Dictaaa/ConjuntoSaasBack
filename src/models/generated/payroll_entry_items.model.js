'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: payroll_entry_items)
module.exports = (sequelize, DataTypes) => sequelize.define('PayrollEntryItem', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    payrollEntryId: { type: DataTypes.UUID, allowNull: false, field: 'payroll_entry_id' },
    itemType: { type: DataTypes.ENUM('earning', 'deduction', 'employer_contribution', 'provision'), allowNull: false, field: 'item_type' },
    conceptCode: { type: DataTypes.STRING(40), allowNull: false, field: 'concept_code' },
    name: { type: DataTypes.STRING(150), allowNull: false, field: 'name' },
    baseAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'base_amount' },
    rate: { type: DataTypes.DECIMAL(8, 4), allowNull: true, field: 'rate' },
    amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'amount' },
    sortOrder: { type: DataTypes.SMALLINT, allowNull: true, field: 'sort_order' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'payroll_entry_items', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
