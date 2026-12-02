'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: saas_invoices)
module.exports = (sequelize, DataTypes) => sequelize.define('SaasInvoice', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    companyId: { type: DataTypes.UUID, allowNull: false, field: 'company_id' },
    subscriptionId: { type: DataTypes.UUID, allowNull: true, field: 'subscription_id' },
    invoiceNumber: { type: DataTypes.STRING(30), allowNull: false, field: 'invoice_number' },
    issueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'issue_date' },
    dueDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'due_date' },
    periodStart: { type: DataTypes.DATEONLY, allowNull: true, field: 'period_start' },
    periodEnd: { type: DataTypes.DATEONLY, allowNull: true, field: 'period_end' },
    subtotal: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'subtotal' },
    taxTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'tax_total' },
    total: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'total' },
    currency: { type: DataTypes.CHAR(3), allowNull: true, field: 'currency' },
    status: { type: DataTypes.ENUM('draft', 'open', 'paid', 'void', 'uncollectible'), allowNull: true, field: 'status' },
    paidAt: { type: DataTypes.DATE, allowNull: true, field: 'paid_at' },
    pdfUrl: { type: DataTypes.TEXT, allowNull: true, field: 'pdf_url' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'saas_invoices', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
