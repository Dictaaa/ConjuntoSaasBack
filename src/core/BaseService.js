'use strict';
const { Op } = require('sequelize');
const { NotFound } = require('./errors');

const MAX_LIMIT = 100;

/**
 * CRUD genérico multi-tenant. Aunque PostgreSQL ya aísla con RLS, aquí SIEMPRE se filtra por
 * complexId (defensa en profundidad) y se impide que el cliente escriba complexId/id.
 *
 * opts: { searchFields, filters, sortFields, defaultSort, listInclude, detailInclude, tenant=true }
 */
class BaseService {
  constructor(model, opts = {}) {
    this.model = model;
    this.opts = { searchFields: [], filters: [], sortFields: [], defaultSort: [['createdAt', 'DESC']], tenant: true, ...opts };
  }

  scope(ctx, where = {}) {
    return this.opts.tenant ? { ...where, complexId: ctx.complexId } : where;
  }

  /** Gancho: filtro extra por usuario (ej. un residente solo ve sus viviendas). Sobrescribir en el service. */
  async baseWhere(_ctx) { return {}; }
  /** Gancho: filtros derivados de la query (rangos de fechas, etc.). Sobrescribir en el service. */
  queryWhere(_ctx, _query) { return {}; }

  async list(ctx, query = {}) {
    const { page = 1, limit = 25, sort, search } = query;
    // Cada condición es independiente y se combina con AND: ninguna (búsqueda, filtros, rangos) puede pisar a la de visibilidad
    const conds = [this.scope(ctx), await this.baseWhere(ctx), this.queryWhere(ctx, query)];
    const eq = {};
    for (const f of this.opts.filters) if (query[f] !== undefined && query[f] !== '') eq[f] = query[f];
    conds.push(eq);
    if (search && this.opts.searchFields.length) {
      conds.push({ [Op.or]: this.opts.searchFields.map((f) => ({ [f]: { [Op.iLike]: `%${String(search).replace(/[%_]/g, '\\$&')}%` } })) });
    }
    const where = { [Op.and]: conds.filter((c) => c && (Object.keys(c).length || Object.getOwnPropertySymbols(c).length)) };
    const lim = Math.min(Number(limit) || 25, MAX_LIMIT);
    const pg = Math.max(Number(page) || 1, 1);
    const { rows, count } = await this.model.findAndCountAll({
      where,
      include: this.opts.listInclude,
      order: this.parseSort(sort),
      limit: lim,
      offset: (pg - 1) * lim,
      distinct: true,
    });
    return { rows, meta: { page: pg, limit: lim, total: count, pages: Math.ceil(count / lim) } };
  }

  parseSort(sort) {
    if (!sort) return this.opts.defaultSort;
    const order = String(sort).split(',').map((s) => {
      const [field, dir = 'asc'] = s.split(':');
      return this.opts.sortFields.includes(field) ? [field, dir.toLowerCase() === 'desc' ? 'DESC' : 'ASC'] : null;
    }).filter(Boolean);
    return order.length ? order : this.opts.defaultSort;
  }

  async findOrFail(ctx, id, extra = {}) {
    const row = await this.model.findOne({ where: { [Op.and]: [this.scope(ctx, { id }), await this.baseWhere(ctx)] }, ...extra });
    if (!row) throw NotFound(this.model.name);
    return row;
  }

  getById(ctx, id) { return this.findOrFail(ctx, id, { include: this.opts.detailInclude }); }

  async create(ctx, payload) {
    const data = this.opts.tenant ? { ...payload, complexId: ctx.complexId } : { ...payload };
    delete data.id;
    const row = await this.model.create(data);
    return row.reload({ include: this.opts.detailInclude }); // trae defaults / columnas generadas de la BD
  }

  async update(ctx, id, payload) {
    const row = await this.findOrFail(ctx, id);
    const data = { ...payload };
    delete data.id; delete data.complexId;
    await row.update(data);
    return row.reload({ include: this.opts.detailInclude });
  }

  async remove(ctx, id) {
    const row = await this.findOrFail(ctx, id);
    await row.destroy(); // borrado lógico (deleted_at) en modelos paranoid
  }
}
module.exports = BaseService;
