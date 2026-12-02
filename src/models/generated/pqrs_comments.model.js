'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: pqrs_comments)
module.exports = (sequelize, DataTypes) => sequelize.define('PqrsComment', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    requestId: { type: DataTypes.UUID, allowNull: false, field: 'request_id' },
    authorUserId: { type: DataTypes.UUID, allowNull: true, field: 'author_user_id' },
    authorPersonId: { type: DataTypes.UUID, allowNull: true, field: 'author_person_id' },
    body: { type: DataTypes.TEXT, allowNull: false, field: 'body' },
    isInternal: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_internal' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'pqrs_comments', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
