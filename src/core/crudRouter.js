'use strict';
const express = require('express');
const { z } = require('zod');
const validate = require('../middlewares/validate');
const authorize = require('../middlewares/authorize');
const { route, ok, created, noContent } = require('./http');

const idParams = z.object({ id: z.string().uuid() });
const listQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  sort: z.string().max(100).optional(),
  search: z.string().max(100).optional(),
}).passthrough();

/**
 * Router CRUD estándar:
 *   GET /  ·  GET /:id  ·  POST /  ·  PATCH /:id  ·  DELETE /:id
 * Permisos: <permission>.view|create|update|delete (tabla permissions).
 * schemas: { create: zodObject, update: zodObject, query?: zodObject (filtros extra) }
 */
function crudRouter({ service, permission, schemas }) {
  const r = express.Router();
  r.get('/', authorize(`${permission}.view`), validate({ query: schemas.query ? listQuery.merge(schemas.query) : listQuery }),
    route(async (req) => { const { rows, meta } = await service.list(req.ctx, req.query); return ok(rows, meta); }));
  r.get('/:id', authorize(`${permission}.view`), validate({ params: idParams }),
    route(async (req) => ok(await service.getById(req.ctx, req.params.id))));
  r.post('/', authorize(`${permission}.create`), validate({ body: schemas.create }),
    route(async (req) => created(await service.create(req.ctx, req.body))));
  r.patch('/:id', authorize(`${permission}.update`), validate({ params: idParams, body: schemas.update }),
    route(async (req) => ok(await service.update(req.ctx, req.params.id, req.body))));
  r.delete('/:id', authorize(`${permission}.delete`), validate({ params: idParams }),
    route(async (req) => { await service.remove(req.ctx, req.params.id); return noContent(); }));
  return r;
}
module.exports = { crudRouter, idParams };
