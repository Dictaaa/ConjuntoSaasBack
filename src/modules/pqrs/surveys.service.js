'use strict';
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { Conflict, NotFound, Unprocessable } = require('../../core/errors');
const { Survey, SurveyQuestion, SurveyResponse, SurveyAnswer, PqrsRequest } = require('../../models');

const STAFF = 'surveys.update';
const isStaff = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has(STAFF);
const qInc = [{ model: SurveyQuestion, as: 'surveyQuestions' }];
const sorted = (j) => { if (j.surveyQuestions) j.surveyQuestions.sort((a, b) => a.sortOrder - b.sortOrder); return j; };

class SurveysService extends BaseService {
  constructor() {
    super(Survey, { searchFields: ['title'], filters: ['status', 'surveyType'], sortFields: ['createdAt', 'startsAt', 'endsAt', 'title'], defaultSort: [['createdAt', 'DESC']], detailInclude: qInc });
  }
  /** El residente solo ve encuestas activas y dentro de su ventana de fechas. */
  baseWhere(ctx) {
    if (isStaff(ctx)) return {};
    const now = new Date();
    return { status: 'active', [Op.and]: [{ [Op.or]: [{ startsAt: null }, { startsAt: { [Op.lte]: now } }] }, { [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gte]: now } }] }] };
  }
  async list(ctx, q) {
    const r = await super.list(ctx, q);
    const answered = new Set((await SurveyResponse.findAll({ where: { createdBy: ctx.userId, surveyId: r.rows.map((s) => s.id) }, attributes: ['surveyId'] })).map((x) => x.surveyId));
    return { rows: r.rows.map((s) => ({ ...s.toJSON(), answered: answered.has(s.id) })), meta: r.meta };
  }
  async getById(ctx, id) {
    const row = await this.findOrFail(ctx, id, { include: qInc });
    const answered = !!(await SurveyResponse.count({ where: { surveyId: id, createdBy: ctx.userId } }));
    return { ...sorted(row.toJSON()), answered, ...(isStaff(ctx) ? { responsesCount: await SurveyResponse.count({ where: { surveyId: id } }) } : {}) };
  }
  mapQuestions(ctx, id, qs) { return qs.map((q, i) => ({ ...q, complexId: ctx.complexId, surveyId: id, sortOrder: q.sortOrder ?? i, options: ['single_choice', 'multiple_choice'].includes(q.questionType) ? q.options : null })); }

  async create(ctx, dto) {
    const { questions, ...data } = dto;
    if (data.startsAt && data.endsAt && data.endsAt <= data.startsAt) throw Unprocessable('endsAt debe ser posterior a startsAt');
    const s = await Survey.create({ ...data, complexId: ctx.complexId, status: 'draft' });
    await SurveyQuestion.bulkCreate(this.mapQuestions(ctx, s.id, questions));
    return this.getById(ctx, s.id);
  }
  async update(ctx, id, dto) {
    const s = await this.findOrFail(ctx, id);
    if (s.status === 'closed') throw Conflict('La encuesta está cerrada', 'SURVEY_CLOSED');
    const next = { ...s.toJSON(), ...dto };
    if (next.startsAt && next.endsAt && new Date(next.endsAt) <= new Date(next.startsAt)) throw Unprocessable('endsAt debe ser posterior a startsAt');
    await s.update(dto);
    return this.getById(ctx, id);
  }
  async replaceQuestions(ctx, id, qs) {
    const s = await this.findOrFail(ctx, id);
    if (await SurveyResponse.count({ where: { surveyId: id } })) throw Conflict('La encuesta ya tiene respuestas: no se pueden cambiar las preguntas', 'HAS_RESPONSES');
    await SurveyQuestion.destroy({ where: { surveyId: id }, force: true });
    await SurveyQuestion.bulkCreate(this.mapQuestions(ctx, id, qs));
    return this.getById(ctx, s.id);
  }
  async publish(ctx, id) {
    const s = await this.findOrFail(ctx, id);
    if (s.status !== 'draft') throw Conflict(`La encuesta está "${s.status}"`, 'NOT_DRAFT');
    if (!(await SurveyQuestion.count({ where: { surveyId: id } }))) throw Unprocessable('La encuesta no tiene preguntas');
    await s.update({ status: 'active', startsAt: s.startsAt || new Date() });
    return this.getById(ctx, id);
  }
  async close(ctx, id) {
    const s = await this.findOrFail(ctx, id);
    if (s.status !== 'active') throw Conflict('Solo se cierra una encuesta activa', 'NOT_ACTIVE');
    await s.update({ status: 'closed', endsAt: s.endsAt && s.endsAt < new Date() ? s.endsAt : new Date() });
    return this.getById(ctx, id);
  }
  async remove(ctx, id) {
    await this.findOrFail(ctx, id);
    if (await SurveyResponse.count({ where: { surveyId: id } })) throw Conflict('La encuesta tiene respuestas: ciérrela en vez de eliminarla', 'HAS_RESPONSES');
    return super.remove(ctx, id);
  }

  /** Valida cada respuesta contra el tipo de su pregunta. */
  validateAnswers(questions, answers) {
    const issues = [], byQ = new Map(), qmap = new Map(questions.map((q) => [q.id, q]));
    for (const a of answers) {
      if (!qmap.has(a.questionId)) issues.push({ field: a.questionId, message: 'La pregunta no pertenece a esta encuesta' });
      else if (byQ.has(a.questionId)) issues.push({ field: a.questionId, message: 'Pregunta respondida más de una vez' });
      else byQ.set(a.questionId, a);
    }
    for (const q of questions) {
      const a = byQ.get(q.id), f = q.questionText.slice(0, 40);
      if (!a) { if (q.isRequired) issues.push({ field: f, message: 'Pregunta obligatoria sin respuesta' }); continue; }
      const opts = q.options || [], arr = a.answerOptions || [];
      if (q.questionType === 'rating' && !(Number.isInteger(a.answerNumber) && a.answerNumber >= 1 && a.answerNumber <= 5)) issues.push({ field: f, message: 'La calificación debe ser un entero de 1 a 5' });
      else if (q.questionType === 'number' && !Number.isFinite(a.answerNumber)) issues.push({ field: f, message: 'Se esperaba un número' });
      else if (q.questionType === 'text' && !(a.answerText && a.answerText.trim())) issues.push({ field: f, message: 'La respuesta de texto está vacía' });
      else if (q.questionType === 'yes_no' && !['yes', 'no'].includes(a.answerText)) issues.push({ field: f, message: 'Responde "yes" o "no"' });
      else if (q.questionType === 'single_choice' && !(arr.length === 1 && opts.includes(arr[0]))) issues.push({ field: f, message: `Elige exactamente una de: ${opts.join(', ')}` });
      else if (q.questionType === 'multiple_choice' && !(arr.length >= 1 && arr.every((x) => opts.includes(x)))) issues.push({ field: f, message: `Elige una o más de: ${opts.join(', ')}` });
    }
    if (issues.length) throw Unprocessable('Respuestas inválidas', issues);
  }

  async respond(ctx, id, dto) {
    const s = await this.findOrFail(ctx, id, { include: qInc });
    const now = new Date();
    if (s.status !== 'active' || (s.startsAt && s.startsAt > now) || (s.endsAt && s.endsAt < now)) throw Conflict('La encuesta no está abierta', 'SURVEY_NOT_OPEN');
    if (await SurveyResponse.count({ where: { surveyId: id, createdBy: ctx.userId, pqrsRequestId: dto.pqrsRequestId || null } })) throw Conflict('Ya respondiste esta encuesta', 'ALREADY_ANSWERED');
    if (dto.pqrsRequestId) {
      const t = await PqrsRequest.findOne({ where: { id: dto.pqrsRequestId, complexId: ctx.complexId, [Op.or]: [{ createdBy: ctx.userId }, ...(ctx.personId ? [{ requesterPersonId: ctx.personId }] : [])] } });
      if (!t) throw NotFound('Ticket');
    }
    this.validateAnswers(s.surveyQuestions, dto.answers);
    // Anónima: no se guarda la persona (created_by solo evita respuestas duplicadas)
    const resp = await SurveyResponse.create({ complexId: ctx.complexId, surveyId: id, respondentPersonId: s.isAnonymous ? null : ctx.personId, pqrsRequestId: dto.pqrsRequestId || null, submittedAt: now, createdBy: ctx.userId });
    await SurveyAnswer.bulkCreate(dto.answers.map((a) => ({ complexId: ctx.complexId, responseId: resp.id, questionId: a.questionId, answerText: a.answerText ?? null, answerNumber: a.answerNumber ?? null, answerOptions: a.answerOptions ?? null })));
    return { responseId: resp.id, submittedAt: now };
  }

  /** Resultados agregados por pregunta (solo personal). */
  async results(ctx, id) {
    const s = await this.findOrFail(ctx, id, { include: qInc });
    const responses = await SurveyResponse.findAll({ where: { surveyId: id }, attributes: ['id'] });
    const answers = responses.length ? await SurveyAnswer.findAll({ where: { responseId: responses.map((r) => r.id) } }) : [];
    const by = new Map(); answers.forEach((a) => { if (!by.has(a.questionId)) by.set(a.questionId, []); by.get(a.questionId).push(a); });
    const questions = sorted(s.toJSON()).surveyQuestions.map((q) => {
      const rows = by.get(q.id) || [], base = { questionId: q.id, questionText: q.questionText, questionType: q.questionType, answered: rows.length };
      const count = (vals) => vals.reduce((m, x) => { m[x] = (m[x] || 0) + 1; return m; }, {});
      if (['rating', 'number'].includes(q.questionType)) {
        const nums = rows.map((r) => Number(r.answerNumber));
        return { ...base, average: nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100 : null, ...(q.questionType === 'rating' ? { distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, ...count(nums) } } : {}) };
      }
      if (q.questionType === 'yes_no') return { ...base, counts: { yes: 0, no: 0, ...count(rows.map((r) => r.answerText)) } };
      if (['single_choice', 'multiple_choice'].includes(q.questionType)) return { ...base, counts: Object.fromEntries((q.options || []).map((o) => [o, 0])) && { ...Object.fromEntries((q.options || []).map((o) => [o, 0])), ...count(rows.flatMap((r) => r.answerOptions || [])) } };
      return { ...base, texts: rows.map((r) => r.answerText) };
    });
    return { survey: { id: s.id, title: s.title, status: s.status, isAnonymous: s.isAnonymous }, responses: responses.length, questions };
  }
}
module.exports = new SurveysService();
