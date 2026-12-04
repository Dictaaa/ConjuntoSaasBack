'use strict';
/**
 * /public — sin autenticación (página comercial del SaaS).
 *   GET /public/plans   planes visibles en la página de precios (is_public y is_active), con sus funcionalidades incluidas.
 * Solo expone datos comerciales del plan (nunca suscriptores ni empresas). Los planes no son de un conjunto: se leen con
 * la conexión administrativa, igual que la consola de la plataforma.
 */
const express = require('express');
const { route, ok } = require('../../core/http');
const db = require('../platform/platform.db');

const r = express.Router();

r.get('/plans', route(async (_req, res) => {
  const plans = await db.select(`
    SELECT p.id, p.code, p.name, p.description, p.price_monthly, p.price_annual, p.currency,
           p.max_complexes, p.max_units, p.max_users, p.max_storage_mb, p.trial_days, p.sort_order,
           COALESCE((SELECT json_agg(json_build_object('key', f.feature_key, 'name', f.name, 'limitValue', pf.limit_value)
                                     ORDER BY f.module NULLS LAST, f.name)
                       FROM plan_features pf JOIN features f ON f.id = pf.feature_id
                      WHERE pf.plan_id = p.id AND pf.is_enabled AND f.deleted_at IS NULL), '[]'::json) AS features
      FROM plans p
     WHERE p.deleted_at IS NULL AND p.is_public IS NOT FALSE AND p.is_active IS NOT FALSE
     ORDER BY p.sort_order NULLS LAST, p.price_monthly NULLS LAST, p.name`);
  // Cambia poco: el navegador y la CDN pueden guardarlo unos minutos.
  res.set('Cache-Control', 'public, max-age=300');
  return ok(plans.map((p) => ({
    ...p,
    priceMonthly: p.priceMonthly === null ? null : Number(p.priceMonthly),
    priceAnnual: p.priceAnnual === null ? null : Number(p.priceAnnual),
  })));
}));

module.exports = r;
