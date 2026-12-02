'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: report_exports)
module.exports = (sequelize, DataTypes) => sequelize.define('ReportExport', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    reportType: { type: DataTypes.STRING(80), allowNull: false, field: 'report_type' },
    parameters: { type: DataTypes.JSONB, allowNull: true, field: 'parameters' },
    exportFormat: { type: DataTypes.ENUM('xlsx', 'pdf', 'csv'), allowNull: true, field: 'export_format' },
    status: { type: DataTypes.ENUM('queued', 'processing', 'completed', 'failed'), allowNull: true, field: 'status' },
    fileId: { type: DataTypes.UUID, allowNull: true, field: 'file_id' },
    requestedBy: { type: DataTypes.UUID, allowNull: true, field: 'requested_by' },
    startedAt: { type: DataTypes.DATE, allowNull: true, field: 'started_at' },
    completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' },
    errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'report_exports', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
