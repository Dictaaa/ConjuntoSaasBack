'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: assembly_agenda_items)
module.exports = (sequelize, DataTypes) => sequelize.define('AssemblyAgendaItem', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    assemblyId: { type: DataTypes.UUID, allowNull: false, field: 'assembly_id' },
    itemOrder: { type: DataTypes.SMALLINT, allowNull: false, field: 'item_order' },
    title: { type: DataTypes.STRING(255), allowNull: false, field: 'title' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    requiresVote: { type: DataTypes.BOOLEAN, allowNull: true, field: 'requires_vote' },
    presenterPersonId: { type: DataTypes.UUID, allowNull: true, field: 'presenter_person_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'assembly_agenda_items', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
