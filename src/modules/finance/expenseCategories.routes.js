'use strict';
/** Categorías de gasto del conjunto (nómina, vigilancia, servicios…): el conjunto nace con las básicas y puede agregar las suyas. */
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { crudRouter } = require('../../core/crudRouter');
const { Conflict, NotFound } = require('../../core/errors');
const { ExpenseCategory, Expense } = require('../../models');

const uuid = z.string().uuid();
const base = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,30}$/, 'Usa letras, números, guion o guion bajo'),
  name: z.string().trim().min(2).max(150),
  parentId: uuid.nullable(),
  isActive: z.boolean(),
}).strict();
const parentInc = [{ model: ExpenseCategory, as: 'parent', attributes: ['id', 'code', 'name'], required: false }];

class ExpenseCategoriesService extends BaseService {
  constructor() {
    super(ExpenseCategory, { searchFields: ['code', 'name'], filters: ['isActive', 'parentId'], sortFields: ['code', 'name', 'createdAt'], defaultSort: [['name', 'ASC']],
      listInclude: parentInc, detailInclude: parentInc });
  }
  async checkParent(ctx, id, parentId) {
    if (!parentId) return;
    if (parentId === id) throw Conflict('Una categoría no puede ser su propia categoría padre', 'CATEGORY_CYCLE');
    if (!(await ExpenseCategory.count({ where: { id: parentId, complexId: ctx.complexId } }))) throw NotFound('Categoría padre');
  }
  async create(ctx, dto) {
    await this.checkParent(ctx, null, dto.parentId);
    return super.create(ctx, dto);
  }
  async update(ctx, id, dto) {
    await this.checkParent(ctx, id, dto.parentId);
    return super.update(ctx, id, dto);
  }
  /** Con gastos registrados no se elimina (se desactiva). */
  async remove(ctx, id) {
    const row = await this.findOrFail(ctx, id);
    const used = await Expense.count({ where: { expenseCategoryId: id } });
    if (used) throw Conflict(`La categoría tiene ${used} gasto(s): desactívala en lugar de eliminarla`, 'CATEGORY_IN_USE');
    await row.destroy();
  }
}

module.exports = crudRouter({ service: new ExpenseCategoriesService(), permission: 'expenses', schemas: {
  create: base.partial().required({ code: true, name: true }), update: base.partial(),
  query: z.object({ isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional(), parentId: uuid.optional() }) } });
