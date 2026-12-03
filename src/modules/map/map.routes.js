'use strict';
/**
 * /map (funcionalidad map_builder; ver map.service.js)
 *   GET    /map/layers                  planos (filtros layerType, buildingId, floorId, isActive)          map.view
 *   GET    /map/layers/:id              plano con elementos y estado en vivo de lo que representan        map.view
 *   POST   /map/layers · PATCH /:id · DELETE /:id                                                    map.create/update/delete
 *   PUT    /map/layers/:id/elements     guarda todos los elementos del plano (editor)                    map.update
 *   GET    /map/layers/:id/background   imagen de fondo                                                  map.view
 *   GET    /map/catalog?layerId=        entidades para ubicar en el plano                                map.update
 */
const express = require('express');
const { z } = require('zod');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { crudRouter, idParams } = require('../../core/crudRouter');
const { route, ok } = require('../../core/http');
const svc = require('./map.service');

const uuid = z.string().uuid();
const n = (min, max) => z.coerce.number().min(min).max(max);
const LAYER_TYPES = ['site', 'building', 'floor', 'parking', 'amenities'];
const ELEMENT_TYPES = ['boundary', 'building', 'floor_plan', 'unit', 'parking_space', 'common_area', 'access_point', 'asset', 'road', 'green_area', 'label', 'other'];
const GEOMETRIES = ['polygon', 'rect', 'circle', 'polyline', 'point'];

const layer = z.object({
  name: z.string().trim().min(2).max(120),
  layerType: z.enum(LAYER_TYPES),
  buildingId: uuid.nullable(),
  floorId: uuid.nullable(),
  backgroundFileId: uuid.nullable(),
  canvasWidth: n(100, 20000),
  canvasHeight: n(100, 20000),
  metersPerUnit: n(0.0001, 1000).nullable(),
  sortOrder: z.coerce.number().int().min(0).max(999),
  isActive: z.boolean(),
}).strict();

const point = z.tuple([n(-100000, 100000), n(-100000, 100000)]);
const element = z.object({
  id: uuid.optional(),
  elementType: z.enum(ELEMENT_TYPES),
  geometryType: z.enum(GEOMETRIES).default('rect'),
  unitId: uuid.nullable().optional(),
  buildingId: uuid.nullable().optional(),
  commonAreaId: uuid.nullable().optional(),
  parkingSpaceId: uuid.nullable().optional(),
  accessPointId: uuid.nullable().optional(),
  assetId: uuid.nullable().optional(),
  label: z.string().trim().max(120).nullable().optional(),
  x: n(-100000, 100000),
  y: n(-100000, 100000),
  width: n(0, 100000).nullable().optional(),
  height: n(0, 100000).nullable().optional(),
  radius: n(0, 100000).nullable().optional(),
  rotationDeg: n(-360, 360).default(0),
  geometry: z.object({ points: z.array(point).min(2).max(500) }).nullable().optional(),
  zIndex: z.coerce.number().int().min(-1000).max(1000).default(0),
  // shape: variante de dibujo (elipse sobre un rect, árbol sobre un círculo); no cambia la geometría guardada
  style: z.object({ shape: z.enum(['ellipse', 'tree']).optional(), fill: z.string().max(30).optional(), stroke: z.string().max(30).optional(), icon: z.string().max(40).optional(),
    opacity: n(0, 1).optional(), fontSize: n(4, 200).optional() }).strict().default({}),
  isVisible: z.boolean().default(true),
  isClickable: z.boolean().default(true),
}).strict().refine((e) => !['polygon', 'polyline'].includes(e.geometryType) || !!e.geometry, { message: 'Los polígonos necesitan sus puntos', path: ['geometry'] });

const flag = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean().optional());
const query = z.object({ layerType: z.enum(LAYER_TYPES).optional(), buildingId: uuid.optional(), floorId: uuid.optional(), isActive: flag });

const r = express.Router();
r.get('/catalog', authorize('map.update', 'map.create'), validate({ query: z.object({ layerId: uuid.optional() }) }),
  route(async (req) => ok(await svc.catalog(req.ctx, req.query.layerId))));
r.put('/layers/:id/elements', authorize('map.update'), validate({ params: idParams, body: z.object({ elements: z.array(element).max(3000) }).strict() }),
  route(async (req) => ok(await svc.saveElements(req.ctx, req.params.id, req.body.elements))));
r.get('/layers/:id/background', authorize('map.view'), validate({ params: idParams }), route(async (req, res) => {
  const f = await svc.background(req.ctx, req.params.id);
  res.set({ 'Content-Type': f.mimeType || 'application/octet-stream', 'Content-Length': f.buffer.length, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' });
  res.end(f.buffer);
}));
r.use('/layers', crudRouter({ service: svc, permission: 'map', schemas: {
  create: layer.partial().required({ name: true, layerType: true }), update: layer.partial(), query } }));

module.exports = r;
