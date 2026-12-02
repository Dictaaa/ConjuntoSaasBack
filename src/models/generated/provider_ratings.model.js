'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: provider_ratings)
module.exports = (sequelize, DataTypes) => sequelize.define('ProviderRating', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    providerId: { type: DataTypes.UUID, allowNull: false, field: 'provider_id' },
    workOrderId: { type: DataTypes.UUID, allowNull: true, field: 'work_order_id' },
    contractId: { type: DataTypes.UUID, allowNull: true, field: 'contract_id' },
    ratedBy: { type: DataTypes.UUID, allowNull: true, field: 'rated_by' },
    rating: { type: DataTypes.SMALLINT, allowNull: false, field: 'rating' },
    comment: { type: DataTypes.TEXT, allowNull: true, field: 'comment' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'provider_ratings', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
