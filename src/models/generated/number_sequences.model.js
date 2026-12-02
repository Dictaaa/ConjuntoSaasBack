'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: number_sequences)
module.exports = (sequelize, DataTypes) => sequelize.define('NumberSequence', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    sequenceKey: { type: DataTypes.STRING(50), allowNull: false, field: 'sequence_key' },
    prefix: { type: DataTypes.STRING(20), allowNull: true, field: 'prefix' },
    nextValue: { type: DataTypes.BIGINT, allowNull: true, field: 'next_value' },
    padding: { type: DataTypes.SMALLINT, allowNull: true, field: 'padding' },
}, { tableName: 'number_sequences', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
