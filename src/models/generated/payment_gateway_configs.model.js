'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: payment_gateway_configs)
module.exports = (sequelize, DataTypes) => sequelize.define('PaymentGatewayConfig', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    provider: { type: DataTypes.ENUM('wompi', 'payu', 'epayco', 'mercadopago', 'placetopay', 'stripe', 'other'), allowNull: false, field: 'provider' },
    displayName: { type: DataTypes.STRING(100), allowNull: true, field: 'display_name' },
    environment: { type: DataTypes.STRING(12), allowNull: true, field: 'environment' },
    publicKey: { type: DataTypes.TEXT, allowNull: true, field: 'public_key' },
    secretRef: { type: DataTypes.TEXT, allowNull: true, field: 'secret_ref' },
    webhookSecretRef: { type: DataTypes.TEXT, allowNull: true, field: 'webhook_secret_ref' },
    settings: { type: DataTypes.JSONB, allowNull: true, field: 'settings' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'payment_gateway_configs', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
