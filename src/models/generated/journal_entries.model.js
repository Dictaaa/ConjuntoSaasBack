'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: journal_entries)
module.exports = (sequelize, DataTypes) => sequelize.define('JournalEntry', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    fiscalPeriodId: { type: DataTypes.UUID, allowNull: true, field: 'fiscal_period_id' },
    entryNumber: { type: DataTypes.STRING(30), allowNull: false, field: 'entry_number' },
    entryDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'entry_date' },
    description: { type: DataTypes.TEXT, allowNull: false, field: 'description' },
    status: { type: DataTypes.ENUM('draft', 'posted', 'void'), allowNull: true, field: 'status' },
    sourceType: { type: DataTypes.STRING(60), allowNull: true, field: 'source_type' },
    sourceId: { type: DataTypes.UUID, allowNull: true, field: 'source_id' },
    postedAt: { type: DataTypes.DATE, allowNull: true, field: 'posted_at' },
    postedBy: { type: DataTypes.UUID, allowNull: true, field: 'posted_by' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'journal_entries', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
