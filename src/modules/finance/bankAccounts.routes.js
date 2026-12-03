'use strict';
/**
 * Cuentas bancarias y cajas del conjunto. El saldo es una referencia: saldo inicial + recaudos confirmados que entraron a la
 * cuenta − egresos confirmados que salieron de ella, desde la fecha del saldo inicial (la conciliación es otro módulo).
 */
const { z } = require('zod');
const { literal } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { crudRouter } = require('../../core/crudRouter');
const { Conflict } = require('../../core/errors');
const { BankAccount, ExpensePayment, Payment } = require('../../models');

const B = BankAccount.rawAttributes;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const opt = (n) => z.string().trim().max(n).nullable();
const base = z.object({
  bankName: z.string().trim().min(2).max(100),
  accountType: z.enum(B.accountType.type.values),
  accountNumber: opt(40),
  holderName: opt(200),
  holderTaxId: opt(30),
  openingBalance: z.coerce.number().min(-1e12).max(1e12),
  openingBalanceDate: date.nullable(),
  isDefault: z.boolean(),
  isActive: z.boolean(),
}).strict();

const since = (alias) => `(ba.opening_balance_date IS NULL OR ${alias} >= ba.opening_balance_date)`;
const balance = literal(`(SELECT ba.opening_balance
  + COALESCE((SELECT sum(p.amount) FROM payments p WHERE p.bank_account_id = ba.id AND p.status = 'confirmed' AND p.deleted_at IS NULL AND ${since('p.payment_date')}), 0)
  - COALESCE((SELECT sum(e.amount) FROM expense_payments e WHERE e.bank_account_id = ba.id AND e.status = 'confirmed' AND e.deleted_at IS NULL AND ${since('e.payment_date')}), 0)
  FROM bank_accounts ba WHERE ba.id = "BankAccount"."id")`);

class BankAccountsService extends BaseService {
  constructor() {
    super(BankAccount, { searchFields: ['bankName', 'accountNumber', 'holderName'], filters: ['accountType', 'isActive'], sortFields: ['bankName', 'createdAt'],
      defaultSort: [['isDefault', 'DESC'], ['bankName', 'ASC']] });
  }
  async list(ctx, query) {
    // BaseService no admite atributos calculados: se agrega el saldo a cada fila después.
    const res = await super.list(ctx, query);
    if (!res.rows.length) return res;
    const balances = await BankAccount.findAll({ where: { id: res.rows.map((r) => r.id) }, attributes: ['id', [balance, 'currentBalance']], raw: true });
    const byId = new Map(balances.map((b) => [b.id, b.currentBalance]));
    return { ...res, rows: res.rows.map((r) => ({ ...r.toJSON(), currentBalance: byId.get(r.id) ?? null })) };
  }
  async getById(ctx, id) {
    const row = await this.findOrFail(ctx, id, { attributes: { include: [[balance, 'currentBalance']] } });
    return row;
  }
  /** Solo una cuenta principal por conjunto. */
  async unsetOthers(ctx) {
    await BankAccount.update({ isDefault: false }, { where: { complexId: ctx.complexId, isDefault: true } });
  }
  async create(ctx, dto) {
    if (dto.isDefault) await this.unsetOthers(ctx);
    return super.create(ctx, dto);
  }
  async update(ctx, id, dto) {
    await this.findOrFail(ctx, id);
    if (dto.isDefault) await this.unsetOthers(ctx);
    return super.update(ctx, id, dto);
  }
  /** Con movimientos no se elimina (se desactiva). */
  async remove(ctx, id) {
    const row = await this.findOrFail(ctx, id);
    const used = (await Payment.count({ where: { bankAccountId: id } })) + (await ExpensePayment.count({ where: { bankAccountId: id } }));
    if (used) throw Conflict('La cuenta tiene movimientos: desactívala en lugar de eliminarla', 'ACCOUNT_IN_USE');
    await row.destroy();
  }
}

module.exports = crudRouter({ service: new BankAccountsService(), permission: 'bank_accounts', schemas: {
  create: base.partial().required({ bankName: true, accountType: true }), update: base.partial(),
  query: z.object({ accountType: z.enum(B.accountType.type.values).optional(), isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }) } });
