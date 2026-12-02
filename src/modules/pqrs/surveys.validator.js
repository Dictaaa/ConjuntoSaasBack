'use strict';
const { z } = require('zod');
const { Survey, SurveyQuestion } = require('../../models');

const uuid = z.string().uuid();
const question = z.object({
  questionText: z.string().trim().min(3).max(500), questionType: z.enum(SurveyQuestion.rawAttributes.questionType.type.values),
  options: z.array(z.string().trim().min(1).max(200)).min(2).max(30).nullable().optional(), isRequired: z.boolean().default(true), sortOrder: z.coerce.number().int().optional(),
}).strict().refine((q) => !['single_choice', 'multiple_choice'].includes(q.questionType) || (q.options && q.options.length >= 2), { message: 'Las preguntas de opción requieren al menos 2 opciones', path: ['options'] });

const base = z.object({
  title: z.string().trim().min(3).max(200), description: z.string().max(5000).nullable(), surveyType: z.enum(Survey.rawAttributes.surveyType.type.values),
  isAnonymous: z.boolean(), startsAt: z.coerce.date().nullable(), endsAt: z.coerce.date().nullable(),
}).strict();
const answer = z.object({ questionId: uuid, answerText: z.string().max(5000).optional(), answerNumber: z.coerce.number().optional(), answerOptions: z.array(z.string()).max(30).optional() }).strict();

module.exports = {
  create: base.partial().required({ title: true }).extend({ questions: z.array(question).min(1).max(60) }).strict(),
  update: base.partial(),
  questions: z.object({ questions: z.array(question).min(1).max(60) }).strict(),
  respond: z.object({ answers: z.array(answer).min(1).max(60), pqrsRequestId: uuid.nullable().optional() }).strict(),
  query: z.object({ status: z.enum(Survey.rawAttributes.status.type.values).optional(), surveyType: z.enum(Survey.rawAttributes.surveyType.type.values).optional() }),
};
