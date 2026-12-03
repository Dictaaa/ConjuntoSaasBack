'use strict';
/**
 * POST /files — sube un archivo como cuerpo binario (sin multipart):
 *   Content-Type: tipo del archivo · X-File-Name: nombre (codificado con encodeURIComponent)
 * Responde { id, originalName, mimeType, sizeBytes }; el id se usa luego al crear un documento o una versión.
 * Solo tipos de documento e imagen, hasta env.UPLOAD_MAX_MB.
 */
const crypto = require('crypto');
const planLimits = require('../../core/planLimits');
const express = require('express');
const env = require('../../config/env');
const authorize = require('../../middlewares/authorize');
const { route, created } = require('../../core/http');
const { BadRequest } = require('../../core/errors');
const { storage } = require('../../integrations/storage/storage.service');
const { File } = require('../../models');

/** Tipo MIME → extensiones aceptadas. */
const ALLOWED = {
  'application/pdf': ['pdf'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'application/msword': ['doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'application/vnd.ms-excel': ['xls'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
  'application/vnd.ms-powerpoint': ['ppt'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['pptx'],
  'text/plain': ['txt'],
  'text/csv': ['csv'],
};

/** Firmas de los formatos binarios más comunes: el contenido debe coincidir con el tipo declarado. */
const MAGIC = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46],
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/jpeg': [0xff, 0xd8, 0xff],
};

const safeName = (name) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').slice(-120) || 'archivo';

function fileName(req) {
  let raw = req.get('x-file-name') || '';
  try { raw = decodeURIComponent(raw); } catch { /* se usa tal cual */ }
  const name = raw.replace(/[\/]/g, '_').trim().slice(0, 255);
  if (!name) throw BadRequest('Falta el encabezado X-File-Name');
  return name;
}

const r = express.Router();
r.post('/', authorize('documents.create', 'documents.update', 'map.create', 'map.update'),
  express.raw({ type: () => true, limit: `${env.UPLOAD_MAX_MB}mb` }),
  route(async (req) => {
    const { ctx } = req;
    const mimeType = String(req.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const exts = ALLOWED[mimeType];
    if (!exts) throw BadRequest('Tipo de archivo no permitido (PDF, imágenes, Office, TXT o CSV)', { mimeType });
    const originalName = fileName(req);
    const ext = originalName.split('.').pop().toLowerCase();
    if (!exts.includes(ext)) throw BadRequest(`La extensión .${ext} no corresponde al tipo ${mimeType}`);
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buffer.length) throw BadRequest('El archivo está vacío');
    const magic = MAGIC[mimeType];
    if (magic && !magic.every((b, i) => buffer[i] === b)) throw BadRequest('El contenido del archivo no corresponde a su tipo');

    await planLimits.assertWithin(ctx, 'storage', buffer.length / (1024 * 1024)); // espacio de archivos de toda la empresa

    const now = new Date();
    const key = `${ctx.complexId}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}-${safeName(originalName)}`;
    await storage.put(key, buffer, mimeType);
    try {
      const f = await File.create({ complexId: ctx.complexId, storageProvider: storage.provider, bucket: storage.bucket, storageKey: key, originalName, mimeType,
        sizeBytes: buffer.length, checksumSha256: crypto.createHash('sha256').update(buffer).digest('hex'), isPublic: false, uploadedBy: ctx.userId, createdBy: ctx.userId });
      return created({ id: f.id, originalName, mimeType, sizeBytes: buffer.length });
    } catch (e) {
      await storage.remove(key).catch(() => {});
      throw e;
    }
  }));

module.exports = r;
