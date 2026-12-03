'use strict';
/** Categorías de documentos (reglamento, actas, contratos…): cada una propone la visibilidad de sus documentos. */
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { crudRouter } = require('../../core/crudRouter');
const { Conflict } = require('../../core/errors');
const { DocumentCategory, Document } = require('../../models');

const base = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,40}$/, 'Usa letras, números, guion o guion bajo'),
  name: z.string().trim().min(2).max(150),
  description: z.string().max(1000).nullable(),
  retentionYears: z.coerce.number().int().min(0).max(100).nullable(),
  defaultVisibility: z.enum(DocumentCategory.rawAttributes.defaultVisibility.type.values),
  sortOrder: z.coerce.number().int().min(0).max(1000),
  isActive: z.boolean(),
}).strict();

class DocumentCategoriesService extends BaseService {
  constructor() {
    super(DocumentCategory, { searchFields: ['code', 'name'], filters: ['isActive'], sortFields: ['sortOrder', 'name'], defaultSort: [['sortOrder', 'ASC'], ['name', 'ASC']] });
  }
  async remove(ctx, id) {
    const row = await this.findOrFail(ctx, id);
    const used = await Document.count({ where: { categoryId: id } });
    if (used) throw Conflict(`La categoría tiene ${used} documento(s): desactívala en lugar de eliminarla`, 'CATEGORY_IN_USE');
    await row.destroy();
  }
}

// Ver: cualquiera con documents.view (filtros del portal). Escribir: el personal de documentos.
module.exports = crudRouter({ service: new DocumentCategoriesService(), permission: 'documents', schemas: {
  create: base.partial().required({ code: true, name: true }), update: base.partial(),
  query: z.object({ isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }) } });
