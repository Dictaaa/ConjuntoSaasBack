'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: visit_companions)
module.exports = (sequelize, DataTypes) => sequelize.define('VisitCompanion', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    visitId: { type: DataTypes.UUID, allowNull: false, field: 'visit_id' },
    fullName: { type: DataTypes.STRING(200), allowNull: false, field: 'full_name' },
    documentType: { type: DataTypes.ENUM('CC', 'CE', 'NIT', 'PA', 'TI', 'RC', 'PEP', 'PPT', 'NUIP', 'OTHER'), allowNull: true, field: 'document_type' },
    documentNumber: { type: DataTypes.STRING(30), allowNull: true, field: 'document_number' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'visit_companions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
