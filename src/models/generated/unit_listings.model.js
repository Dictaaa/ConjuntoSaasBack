'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: unit_listings)
module.exports = (sequelize, DataTypes) => sequelize.define('UnitListing', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    unitId: { type: DataTypes.UUID, allowNull: false, field: 'unit_id' },
    listingType: { type: DataTypes.ENUM('sale', 'rent'), allowNull: false, field: 'listing_type' },
    listingStatus: { type: DataTypes.ENUM('active', 'paused', 'closed_sold', 'closed_rented', 'cancelled'), allowNull: true, field: 'listing_status' },
    price: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'price' },
    currency: { type: DataTypes.CHAR(3), allowNull: true, field: 'currency' },
    contactPersonId: { type: DataTypes.UUID, allowNull: true, field: 'contact_person_id' },
    description: { type: DataTypes.TEXT, allowNull: true, field: 'description' },
    publishedAt: { type: DataTypes.DATE, allowNull: true, field: 'published_at' },
    closedAt: { type: DataTypes.DATE, allowNull: true, field: 'closed_at' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'unit_listings', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
