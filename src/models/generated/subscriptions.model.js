'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: subscriptions)
module.exports = (sequelize, DataTypes) => sequelize.define('Subscription', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    companyId: { type: DataTypes.UUID, allowNull: false, field: 'company_id' },
    planId: { type: DataTypes.UUID, allowNull: false, field: 'plan_id' },
    status: { type: DataTypes.ENUM('trialing', 'active', 'past_due', 'suspended', 'canceled', 'expired'), allowNull: true, field: 'status' },
    billingCycle: { type: DataTypes.ENUM('monthly', 'quarterly', 'semiannual', 'annual'), allowNull: true, field: 'billing_cycle' },
    startedAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'started_at' },
    trialEndsAt: { type: DataTypes.DATE, allowNull: true, field: 'trial_ends_at' },
    currentPeriodStart: { type: DataTypes.DATE, allowNull: true, field: 'current_period_start' },
    currentPeriodEnd: { type: DataTypes.DATE, allowNull: true, field: 'current_period_end' },
    cancelAtPeriodEnd: { type: DataTypes.BOOLEAN, allowNull: true, field: 'cancel_at_period_end' },
    canceledAt: { type: DataTypes.DATE, allowNull: true, field: 'canceled_at' },
    cancelReason: { type: DataTypes.TEXT, allowNull: true, field: 'cancel_reason' },
    autoRenew: { type: DataTypes.BOOLEAN, allowNull: true, field: 'auto_renew' },
    price: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'price' },
    discountPct: { type: DataTypes.DECIMAL(5, 2), allowNull: true, field: 'discount_pct' },
    currency: { type: DataTypes.CHAR(3), allowNull: true, field: 'currency' },
    externalCustomerId: { type: DataTypes.STRING(120), allowNull: true, field: 'external_customer_id' },
    externalSubscriptionId: { type: DataTypes.STRING(120), allowNull: true, field: 'external_subscription_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'subscriptions', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
