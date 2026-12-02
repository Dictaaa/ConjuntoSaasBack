'use strict';
const { z } = require('zod');
const { WorkOrder, WorkOrderCost } = require('../../models');

const W = WorkOrder.rawAttributes;
const uuid = z.string().uuid();
const when = z.coerce.date();
const taskItem = z.union([z.string().trim().min(1).max(255), z.object({ description: z.string().trim().min(1).max(255) }).strict()]);
const assignee = z.object({ employeeId: uuid, role: z.enum(['lead', 'assistant']).default('assistant') }).strict();
const money = z.coerce.number().min(0).max(1e12);

const fields = {
  title: z.string().trim().min(3).max(200), description: z.string().max(5000).nullable(), orderType: z.enum(W.orderType.type.values), priority: z.enum(W.priority.type.values),
  assetId: uuid.nullable(), categoryId: uuid.nullable(), unitId: uuid.nullable(), commonAreaId: uuid.nullable(), locationDescription: z.string().max(255).nullable(),
  scheduledStartAt: when.nullable(), scheduledEndAt: when.nullable(), estimatedCost: money.nullable(), budgetAmount: money.nullable(), assignedProviderId: uuid.nullable(),
};
const rangeOk = (b) => !b.scheduledStartAt || !b.scheduledEndAt || b.scheduledEndAt >= b.scheduledStartAt;
const rangeMsg = { message: 'scheduledEndAt no puede ser anterior a scheduledStartAt', path: ['scheduledEndAt'] };

module.exports = {
  create: z.object({ ...fields, tasks: z.array(taskItem).max(100), assignees: z.array(assignee).max(20) }).partial().required({ title: true }).strict().refine(rangeOk, rangeMsg),
  update: z.object(fields).partial().strict().refine(rangeOk, rangeMsg),
  assign: z.object({ assignees: z.array(assignee).max(20).optional(), providerId: uuid.nullable().optional() }).strict().refine((b) => b.assignees !== undefined || b.providerId !== undefined, { message: 'Indica assignees o providerId' }),
  schedule: z.object({ scheduledStartAt: when, scheduledEndAt: when.nullable().optional() }).strict().refine((b) => !b.scheduledEndAt || b.scheduledEndAt >= b.scheduledStartAt, rangeMsg),
  reason: z.object({ reason: z.string().trim().min(3).max(500) }).strict(),
  complete: z.object({ completionNotes: z.string().trim().max(5000).optional(), acceptPendingTasks: z.boolean().default(false) }).strict().default({}),
  verify: z.object({ satisfactionRating: z.coerce.number().int().min(1).max(5).optional(), notes: z.string().trim().max(2000).optional() }).strict().default({}),
  cancel: z.object({ reason: z.string().trim().min(3).max(500), advancePlan: z.boolean().default(false) }).strict(),
  task: z.object({ description: z.string().trim().min(1).max(255) }).strict(),
  taskToggle: z.object({ isCompleted: z.boolean() }).strict(),
  cost: z.object({ costType: z.enum(WorkOrderCost.rawAttributes.costType.type.values).default('material'), description: z.string().trim().min(2).max(255), quantity: z.coerce.number().positive().max(1e7).default(1),
    unitCost: money, providerId: uuid.nullable().optional() }).strict(),
  taskParams: z.object({ id: uuid, taskId: uuid }), costParams: z.object({ id: uuid, costId: uuid }),
  fromRequest: z.object({ ...fields, tasks: z.array(taskItem).max(100), assignees: z.array(assignee).max(20) }).partial().omit({ title: true }).strict().default({}),
  query: z.object({
    status: z.enum(W.status.type.values).optional(), priority: z.enum(W.priority.type.values).optional(), orderType: z.enum(W.orderType.type.values).optional(), assetId: uuid.optional(), categoryId: uuid.optional(),
    unitId: uuid.optional(), assignedProviderId: uuid.optional(), overdue: z.enum(['true', 'false']).transform((v) => v === 'true').optional(), mine: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
};
