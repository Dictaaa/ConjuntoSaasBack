'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: assembly_attendances)
module.exports = (sequelize, DataTypes) => sequelize.define('AssemblyAttendance', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    assemblyId: { type: DataTypes.UUID, allowNull: false, field: 'assembly_id' },
    unitId: { type: DataTypes.UUID, allowNull: false, field: 'unit_id' },
    attendeePersonId: { type: DataTypes.UUID, allowNull: false, field: 'attendee_person_id' },
    attendanceType: { type: DataTypes.ENUM('owner', 'proxy', 'legal_representative'), allowNull: true, field: 'attendance_type' },
    proxyId: { type: DataTypes.UUID, allowNull: true, field: 'proxy_id' },
    coefficient: { type: DataTypes.DECIMAL(12, 9), allowNull: false, field: 'coefficient' },
    hasVotingRight: { type: DataTypes.BOOLEAN, allowNull: true, field: 'has_voting_right' },
    votingRestrictionReason: { type: DataTypes.STRING(255), allowNull: true, field: 'voting_restriction_reason' },
    isVirtual: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_virtual' },
    checkedInAt: { type: DataTypes.DATE, allowNull: true, field: 'checked_in_at' },
    checkedOutAt: { type: DataTypes.DATE, allowNull: true, field: 'checked_out_at' },
    signatureFileId: { type: DataTypes.UUID, allowNull: true, field: 'signature_file_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'assembly_attendances', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
