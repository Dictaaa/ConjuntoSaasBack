'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: votes)
module.exports = (sequelize, DataTypes) => sequelize.define('Vote', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    votingId: { type: DataTypes.UUID, allowNull: false, field: 'voting_id' },
    optionId: { type: DataTypes.UUID, allowNull: false, field: 'option_id' },
    attendanceId: { type: DataTypes.UUID, allowNull: false, field: 'attendance_id' },
    unitId: { type: DataTypes.UUID, allowNull: false, field: 'unit_id' },
    coefficientWeight: { type: DataTypes.DECIMAL(12, 9), allowNull: false, field: 'coefficient_weight' },
    castByPersonId: { type: DataTypes.UUID, allowNull: true, field: 'cast_by_person_id' },
    isProxyVote: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_proxy_vote' },
    castAt: { type: DataTypes.DATE, allowNull: true, field: 'cast_at' },
    ipAddress: { type: DataTypes.INET, allowNull: true, field: 'ip_address' },
}, { tableName: 'votes', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt' });
