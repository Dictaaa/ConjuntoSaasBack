'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: journal_entry_lines)
module.exports = (sequelize, DataTypes) => sequelize.define('JournalEntryLine', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    journalEntryId: { type: DataTypes.UUID, allowNull: false, field: 'journal_entry_id' },
    accountId: { type: DataTypes.UUID, allowNull: false, field: 'account_id' },
    description: { type: DataTypes.STRING(255), allowNull: true, field: 'description' },
    debit: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'debit' },
    credit: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'credit' },
    unitId: { type: DataTypes.UUID, allowNull: true, field: 'unit_id' },
    personId: { type: DataTypes.UUID, allowNull: true, field: 'person_id' },
    providerId: { type: DataTypes.UUID, allowNull: true, field: 'provider_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'journal_entry_lines', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
