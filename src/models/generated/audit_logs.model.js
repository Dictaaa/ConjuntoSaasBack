'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: audit_logs, PK compuesta)
module.exports = (sequelize, DataTypes) => sequelize.define('AuditLog', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    companyId: { type: DataTypes.UUID, allowNull: true, field: 'company_id' },
    complexId: { type: DataTypes.UUID, allowNull: true, field: 'complex_id' },
    userId: { type: DataTypes.UUID, allowNull: true, field: 'user_id' },
    action: { type: DataTypes.STRING(20), allowNull: false, field: 'action' },
    tableName: { type: DataTypes.STRING(63), allowNull: true, field: 'table_name' },
    recordId: { type: DataTypes.UUID, allowNull: true, field: 'record_id' },
    oldData: { type: DataTypes.JSONB, allowNull: true, field: 'old_data' },
    newData: { type: DataTypes.JSONB, allowNull: true, field: 'new_data' },
    changedFields: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: true, field: 'changed_fields' },
    ipAddress: { type: DataTypes.INET, allowNull: true, field: 'ip_address' },
    userAgent: { type: DataTypes.TEXT, allowNull: true, field: 'user_agent' },
    requestId: { type: DataTypes.STRING(64), allowNull: true, field: 'request_id' },
}, { tableName: 'audit_logs', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: false });
