'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: dashboard_snapshots)
module.exports = (sequelize, DataTypes) => sequelize.define('DashboardSnapshot', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    snapshotDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'snapshot_date' },
    metrics: { type: DataTypes.JSONB, allowNull: false, field: 'metrics' },
}, { tableName: 'dashboard_snapshots', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
