'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: payslips)
module.exports = (sequelize, DataTypes) => sequelize.define('Payslip', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    payrollEntryId: { type: DataTypes.UUID, allowNull: false, field: 'payroll_entry_id' },
    payslipNumber: { type: DataTypes.STRING(30), allowNull: false, field: 'payslip_number' },
    issuedAt: { type: DataTypes.DATE, allowNull: true, field: 'issued_at' },
    fileId: { type: DataTypes.UUID, allowNull: true, field: 'file_id' },
    sentAt: { type: DataTypes.DATE, allowNull: true, field: 'sent_at' },
    viewedAt: { type: DataTypes.DATE, allowNull: true, field: 'viewed_at' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'payslips', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
