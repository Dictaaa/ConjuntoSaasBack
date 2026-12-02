'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: documents)
module.exports = (sequelize, DataTypes) => sequelize.define('Document', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    categoryId: { type: DataTypes.UUID, allowNull: true, field: 'category_id' },
    docType: { type: DataTypes.ENUM('regulation', 'assembly_minutes', 'council_minutes', 'contract', 'insurance_policy', 'certificate', 'invoice', 'receipt', 'employee_document', 'owner_document', 'coexistence_manual', 'provider_document', 'legal', 'financial', 'plan_drawing', 'other'), allowNull: true, field: 'doc_type' },
    title: { type: DataTypes.STRING(255), allowNull: false, field: 'title' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    documentNumber: { type: DataTypes.STRING(60), allowNull: true, field: 'document_number' },
    issueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'issue_date' },
    expiresAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'expires_at' },
    reminderDays: { type: DataTypes.SMALLINT, allowNull: true, field: 'reminder_days' },
    visibility: { type: DataTypes.ENUM('all_residents', 'owners_only', 'council', 'admin_only', 'restricted'), allowNull: true, field: 'visibility' },
    status: { type: DataTypes.ENUM('active', 'expired', 'archived', 'superseded'), allowNull: true, field: 'status' },
    isConfidential: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_confidential' },
    tags: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: true, field: 'tags' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'documents', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
