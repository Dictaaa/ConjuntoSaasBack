'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: fiscal_periods)
module.exports = (sequelize, DataTypes) => sequelize.define('FiscalPeriod', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    year: { type: DataTypes.SMALLINT, allowNull: false, field: 'year' },
    month: { type: DataTypes.SMALLINT, allowNull: false, field: 'month' },
    startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
    endDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'end_date' },
    status: { type: DataTypes.ENUM('open', 'closed', 'locked'), allowNull: true, field: 'status' },
    closedAt: { type: DataTypes.DATE, allowNull: true, field: 'closed_at' },
    closedBy: { type: DataTypes.UUID, allowNull: true, field: 'closed_by' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'fiscal_periods', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
