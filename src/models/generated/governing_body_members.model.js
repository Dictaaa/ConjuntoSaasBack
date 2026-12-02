'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: governing_body_members)
module.exports = (sequelize, DataTypes) => sequelize.define('GoverningBodyMember', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    personId: { type: DataTypes.UUID, allowNull: false, field: 'person_id' },
    position: { type: DataTypes.ENUM('administrator', 'council_president', 'council_vice_president', 'council_secretary', 'council_member', 'alternate_member', 'fiscal_auditor', 'coexistence_committee_member', 'assembly_president', 'other'), allowNull: false, field: 'position' },
    startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
    endDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'end_date' },
    electedInAssemblyId: { type: DataTypes.UUID, allowNull: true, field: 'elected_in_assembly_id' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    notes: { type: DataTypes.TEXT, allowNull: true, field: 'notes' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'governing_body_members', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
