'use strict';
/**
 *   CRUD /documents                         (visibilidad y reglas en documents.service.js)
 *   GET  /documents/:id/file?versionId=&download=true   archivo (inline o descarga)
 *   POST /documents/:id/versions            { fileId, changeNotes }          (documents.update)
 *   PUT  /documents/:id/permissions         { entries: [{ roleId|userId, canDownload, canEdit }] }  (documents.update)
 */
const express = require('express');
const { z } = require('zod');
const svc = require('./documents.service');
const { crudRouter, idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok } = require('../../core/http');
const { Document } = require('../../models');

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const enumOf = (a) => z.enum(Document.rawAttributes[a].type.values);
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

const base = z.object({
  categoryId: uuid.nullable(),
  docType: enumOf('docType'),
  title: z.string().trim().min(3).max(255),
  description: z.string().max(4000).nullable(),
  documentNumber: z.string().trim().max(60).nullable(),
  issueDate: date.nullable(),
  expiresAt: date.nullable(),
  reminderDays: z.coerce.number().int().min(0).max(365).nullable(),
  visibility: enumOf('visibility'),
  status: enumOf('status'),
  isConfidential: z.boolean(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20),
}).strict();

const query = z.object({
  categoryId: uuid.optional(),
  docType: enumOf('docType').optional(),
  visibility: enumOf('visibility').optional(),
  status: enumOf('status').optional(),
  expiring: bool.optional(),
  tag: z.string().max(40).optional(),
});
const fileQuery = z.object({ versionId: uuid.optional(), download: bool.optional() });
const version = z.object({ fileId: uuid, changeNotes: z.string().trim().max(1000).nullable().optional() }).strict();
const permissions = z.object({ entries: z.array(z.object({
  roleId: uuid.nullable().optional(), userId: uuid.nullable().optional(), canDownload: z.boolean().default(true), canEdit: z.boolean().default(false),
}).strict().refine((e) => !!e.roleId !== !!e.userId, { message: 'Cada permiso es para un rol o para un usuario' })).max(100) }).strict();

/** Nombre de archivo seguro para Content-Disposition (ASCII + versión UTF-8). */
const disposition = (kind, name) => `${kind}; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`;

const r = express.Router();
r.get('/:id/file', authorize('documents.view'), validate({ params: idParams, query: fileQuery }), route(async (req, res) => {
  const f = await svc.file(req.ctx, req.params.id, req.query);
  res.set({ 'Content-Type': f.mimeType || 'application/octet-stream', 'Content-Length': f.buffer.length,
    'Content-Disposition': disposition(req.query.download ? 'attachment' : 'inline', f.name), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(f.buffer);
}));
r.post('/:id/versions', authorize('documents.update'), validate({ params: idParams, body: version }), route(async (req) => ok(await svc.addVersion(req.ctx, req.params.id, req.body))));
r.put('/:id/permissions', authorize('documents.update'), validate({ params: idParams, body: permissions }), route(async (req) => ok(await svc.setPermissions(req.ctx, req.params.id, req.body.entries))));
r.use('/', crudRouter({ service: svc, permission: 'documents', schemas: {
  create: base.partial().required({ docType: true, title: true }).extend({ fileId: uuid.optional() }), update: base.partial(), query } }));

module.exports = r;
