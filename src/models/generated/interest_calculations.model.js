'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: interest_calculations)
module.exports = (sequelize, DataTypes) => sequelize.define('InterestCalculation', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    invoiceId: { type: DataTypes.UUID, allowNull: false, field: 'invoice_id' },
    usuryRateId: { type: DataTypes.UUID, allowNull: true, field: 'usury_rate_id' },
    chargedInvoiceItemId: { type: DataTypes.UUID, allowNull: true, field: 'charged_invoice_item_id' },
    calculatedOn: { type: DataTypes.DATEONLY, allowNull: true, field: 'calculated_on' },
    periodStart: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_start' },
    periodEnd: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_end' },
    days: { type: DataTypes.SMALLINT, allowNull: false, field: 'days' },
    principalBalance: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'principal_balance' },
    annualRate: { type: DataTypes.DECIMAL(8, 4), allowNull: false, field: 'annual_rate' },
    interestAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'interest_amount' },
}, { tableName: 'interest_calculations', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
