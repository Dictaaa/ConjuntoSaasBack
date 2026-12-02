'use strict';
const { Op } = require('sequelize');
const { AppError, Conflict, Forbidden, NotFound, Unprocessable } = require('../../core/errors');
const { SCALE, toMicro, fromMicro, pct } = require('./coeff');
const assemblies = require('./assemblies.service');
const { Assembly, AssemblyAgendaItem, AssemblyAttendance, AssemblyDecision, Voting, VotingOption, Vote, Person, Unit } = require('../../models');

const STAFF = 'votings.update';
const E = (s, c, m, d) => new AppError(s, c, m, d);
const isStaff = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has(STAFF);
const APPROVAL = ['simple_majority', 'qualified_70', 'unanimity', 'coefficient_majority'];
const sum = (xs) => xs.reduce((s, x) => s + x, 0);

/**
 * Reglas de resultado (todas con enteros: ver coeff.js). "Votantes" = unidades presentes CON derecho a voto.
 *  - simple_majority:      a favor > 50 % de los coeficientes de los votantes
 *  - qualified_70:         a favor ≥ requiredMajorityPct (70 por defecto) del coeficiente TOTAL del conjunto
 *  - unanimity:            a favor = 100 % del coeficiente total del conjunto
 *  - coefficient_majority: a favor > 50 % del coeficiente total del conjunto
 *  - election:             gana la opción con más coeficiente (empate = tie)
 *  - informative:          solo conteo, sin resultado
 */
class VotingsService {
  async load(ctx, id) {
    const v = await Voting.findOne({ where: { id, complexId: ctx.complexId } });
    if (!v || (v.status === 'draft' && !isStaff(ctx))) throw NotFound('Votación');
    return v;
  }
  async assemblyOf(ctx, assemblyId) {
    const a = await Assembly.findOne({ where: { id: assemblyId, complexId: ctx.complexId } });
    if (!a) throw NotFound('Asamblea');
    return a;
  }
  optionsInc() { return [{ model: VotingOption, as: 'votingOptions', required: false, include: [{ model: Person, as: 'candidatePerson', attributes: ['id', 'fullName'] }] }]; }

  async create(ctx, assemblyId, dto) {
    const a = await this.assemblyOf(ctx, assemblyId);
    if (!['draft', 'convened', 'in_progress', 'postponed'].includes(a.status)) throw Conflict(`La asamblea está "${a.status}"`, 'NOT_OPEN');
    if (dto.agendaItemId && !(await AssemblyAgendaItem.count({ where: { id: dto.agendaItemId, assemblyId } }))) throw NotFound('Punto del orden del día');
    if (dto.voteBasis !== 'coefficient' && !['simple_majority', 'election', 'informative'].includes(dto.votingType)) throw Unprocessable('Con voto por unidad o por persona solo aplican mayoría simple, elección o consulta informativa');
    if (dto.requiredMajorityPct && dto.votingType !== 'qualified_70') throw Unprocessable('requiredMajorityPct solo aplica a la mayoría calificada (qualified_70)');
    let options = dto.options;
    if (!options || !options.length) {
      if (!APPROVAL.includes(dto.votingType)) throw Unprocessable('Indica las opciones (candidatos o alternativas)', [{ field: 'options', message: 'Requerido' }]);
      options = [{ label: 'A favor', optionKind: 'choice' }, { label: 'En contra', optionKind: 'choice' }, { label: 'Abstención', optionKind: 'abstention' }];
    }
    const choices = options.filter((o) => o.optionKind === 'choice');
    if (APPROVAL.includes(dto.votingType) && choices.length !== 2) throw Unprocessable('Una votación de aprobación lleva exactamente dos opciones de elección: la primera es "a favor" y la segunda "en contra"');
    if (!APPROVAL.includes(dto.votingType) && choices.length < 2) throw Unprocessable('Se requieren al menos dos opciones de elección');
    const cands = options.map((o) => o.candidatePersonId).filter(Boolean);
    if (cands.length && (await Person.count({ where: { id: cands, complexId: ctx.complexId } })) !== new Set(cands).size) throw NotFound('Candidato');

    const { options: _o, ...data } = dto;
    const v = await Voting.create({ ...data, complexId: ctx.complexId, assemblyId, status: 'draft', result: 'pending', requiredMajorityPct: dto.votingType === 'qualified_70' ? (dto.requiredMajorityPct || 70) : null });
    await VotingOption.bulkCreate(options.map((o, i) => ({ ...o, complexId: ctx.complexId, votingId: v.id, sortOrder: i })));
    return this.get(ctx, v.id);
  }
  async get(ctx, id) {
    const v = await Voting.findOne({ where: { id, complexId: ctx.complexId }, include: this.optionsInc() });
    if (!v || (v.status === 'draft' && !isStaff(ctx))) throw NotFound('Votación');
    const j = v.toJSON();
    j.votingOptions.sort((x, y) => x.sortOrder - y.sortOrder);
    if (!isStaff(ctx) && ctx.personId) {
      const atts = await AssemblyAttendance.findAll({ where: { assemblyId: v.assemblyId, attendeePersonId: ctx.personId, checkedOutAt: null }, include: [{ model: Unit, as: 'unit', attributes: ['id', 'code'] }] });
      const voted = new Set((await Vote.findAll({ where: { votingId: id, attendanceId: atts.map((a) => a.id) }, attributes: ['attendanceId'] })).map((x) => x.attendanceId));
      j.myBallots = atts.map((a) => ({ unitId: a.unitId, unit: a.unit.code, canVote: a.hasVotingRight, voted: voted.has(a.id) }));   // no se revela por quién votó
    }
    return j;
  }
  async listByAssembly(ctx, assemblyId) {
    await this.assemblyOf(ctx, assemblyId);
    return Voting.findAll({ where: { assemblyId, ...(isStaff(ctx) ? {} : { status: { [Op.ne]: 'draft' } }) }, include: this.optionsInc(), order: [['createdAt', 'ASC']] });
  }

  async open(ctx, id) {
    const v = await this.load(ctx, id), a = await this.assemblyOf(ctx, v.assemblyId);
    if (v.status !== 'draft') throw Conflict(`La votación está "${v.status}"`, 'NOT_DRAFT');
    if (a.status !== 'in_progress') throw E(409, 'ASSEMBLY_NOT_IN_PROGRESS', 'La asamblea debe estar en curso para abrir una votación');
    const q = await assemblies.quorum(ctx, a);
    if (!q.met) throw E(409, 'NO_QUORUM', `No hay quórum para votar (${q.rule}; presentes: ${q.presentPct}%)`);
    await v.update({ status: 'open', openedAt: new Date() });
    return this.get(ctx, id);
  }

  /** Reglas comunes a un voto: votación abierta, asamblea en curso, opción válida y asistente presente, con derecho y sin voto previo. */
  async guard(ctx, v, optionId) {
    if (v.status !== 'open') throw Conflict(`La votación está "${v.status}"`, 'NOT_OPEN');
    const a = await this.assemblyOf(ctx, v.assemblyId);
    if (a.status !== 'in_progress') throw E(409, 'ASSEMBLY_NOT_IN_PROGRESS', 'La asamblea no está en curso');
    if (!(await VotingOption.count({ where: { id: optionId, votingId: v.id } }))) throw NotFound('Opción');
    return a;
  }
  weightOf(v, att) { return v.voteBasis === 'coefficient' ? att.coefficient : 1; }

  /** Un propietario (o apoderado) vota por todas las unidades que representa y que tienen derecho a voto, o solo por las indicadas. */
  async vote(ctx, id, { optionId, unitIds }, ip) {
    const v = await this.load(ctx, id); await this.guard(ctx, v, optionId);
    const mine = await AssemblyAttendance.findAll({ where: { assemblyId: v.assemblyId, attendeePersonId: ctx.personId || null, checkedOutAt: null, complexId: ctx.complexId }, include: [{ model: Unit, as: 'unit', attributes: ['id', 'code'] }] });
    if (!mine.length) throw E(403, 'NOT_PRESENT', 'No estás registrado como presente en esta asamblea');
    let picks = mine;
    if (unitIds) { if (unitIds.some((u) => !mine.find((m) => m.unitId === u))) throw E(403, 'NOT_YOUR_ATTENDANCE', 'Alguna unidad no corresponde a tu asistencia'); picks = mine.filter((m) => unitIds.includes(m.unitId)); }
    const eligible = picks.filter((p) => p.hasVotingRight);
    if (!eligible.length) throw E(422, 'NO_VOTING_RIGHT', picks[0].votingRestrictionReason || 'No tienes derecho a voto');
    const already = new Set((await Vote.findAll({ where: { votingId: id, attendanceId: eligible.map((e) => e.id) }, attributes: ['attendanceId'] })).map((x) => x.attendanceId));
    let todo = eligible.filter((e) => !already.has(e.id));
    if (v.voteBasis === 'person') {                                          // un voto por persona, sin importar cuántas unidades represente
      if (await Vote.count({ where: { votingId: id, castByPersonId: ctx.personId } })) todo = [];
      else todo = todo.slice(0, 1);
    }
    if (!todo.length) throw E(409, 'ALREADY_VOTED', 'Ya votaste en esta votación');
    await Vote.bulkCreate(todo.map((e) => ({ complexId: ctx.complexId, votingId: id, optionId, attendanceId: e.id, unitId: e.unitId, coefficientWeight: this.weightOf(v, e),
      castByPersonId: ctx.personId, isProxyVote: e.attendanceType === 'proxy', castAt: new Date(), ipAddress: ip || null })));
    return { cast: todo.length, units: todo.map((e) => e.unit.code), skippedWithoutRight: picks.length - eligible.length, skippedAlreadyVoted: eligible.length - todo.length };
  }
  /** La administración registra el voto de quien vota a mano o en papeleta (en asambleas presenciales). */
  async manualVote(ctx, id, { attendanceId, optionId }) {
    const v = await this.load(ctx, id); await this.guard(ctx, v, optionId);
    const att = await AssemblyAttendance.findOne({ where: { id: attendanceId, assemblyId: v.assemblyId, complexId: ctx.complexId }, include: [{ model: Unit, as: 'unit', attributes: ['id', 'code'] }] });
    if (!att) throw NotFound('Asistencia');
    if (att.checkedOutAt) throw E(409, 'NOT_PRESENT', 'El asistente ya salió de la asamblea');
    if (!att.hasVotingRight) throw E(422, 'NO_VOTING_RIGHT', att.votingRestrictionReason || 'Sin derecho a voto');
    if (await Vote.count({ where: { votingId: id, attendanceId } })) throw E(409, 'ALREADY_VOTED', 'Esa unidad ya votó');
    if (v.voteBasis === 'person' && (await Vote.count({ where: { votingId: id, castByPersonId: att.attendeePersonId } }))) throw E(409, 'ALREADY_VOTED', 'Esa persona ya votó');
    await Vote.create({ complexId: ctx.complexId, votingId: id, optionId, attendanceId, unitId: att.unitId, coefficientWeight: this.weightOf(v, att), castByPersonId: att.attendeePersonId,
      isProxyVote: att.attendanceType === 'proxy', castAt: new Date() });
    return { cast: 1, unit: att.unit.code };
  }

  // ---------- resultados ----------
  async compute(ctx, v) {
    const a = await this.assemblyOf(ctx, v.assemblyId);
    const [options, votes, atts] = await Promise.all([VotingOption.findAll({ where: { votingId: v.id }, order: [['sortOrder', 'ASC']] }), Vote.findAll({ where: { votingId: v.id } }),
      AssemblyAttendance.findAll({ where: { assemblyId: v.assemblyId } })]);
    const voted = new Set(votes.map((x) => x.attendanceId));
    const eligible = atts.filter((x) => x.hasVotingRight && (!x.checkedOutAt || voted.has(x.id)));
    const coef = v.voteBasis === 'coefficient';
    const eligibleMicro = coef ? sum(eligible.map((x) => toMicro(x.coefficient))) : (v.voteBasis === 'unit' ? eligible.length : new Set(eligible.map((x) => x.attendeePersonId)).size) * SCALE;
    const totalMicro = coef ? toMicro(a.totalCoefficientSnapshot || 0) : 0;
    const castMicro = sum(votes.map((x) => toMicro(x.coefficientWeight)));
    const rows = options.map((o) => {
      const mine = votes.filter((x) => x.optionId === o.id), w = sum(mine.map((x) => toMicro(x.coefficientWeight)));
      return { optionId: o.id, label: o.label, kind: o.optionKind, candidatePersonId: o.candidatePersonId, votes: mine.length, weightMicro: w, weight: coef ? fromMicro(w) : String(mine.length),
        pctOfCast: pct(w, castMicro), pctOfEligible: pct(w, eligibleMicro), ...(coef ? { pctOfTotal: pct(w, totalMicro) } : {}) };
    });
    return { a, options, rows, eligibleMicro, totalMicro, castMicro, votesCount: votes.length, eligibleUnits: eligible.length, coef };
  }
  outcome(v, c) {
    const choices = c.rows.filter((r) => r.kind === 'choice'), [favor, against] = choices;
    const pretty = (n) => `${n}%`;
    if (v.votingType === 'informative') return { result: 'pending', notes: 'Consulta informativa: no genera decisión' };
    if (v.votingType === 'election') {
      const top = Math.max(0, ...choices.map((r) => r.weightMicro)), winners = choices.filter((r) => r.weightMicro === top && top > 0);
      if (winners.length === 1) return { result: 'approved', notes: `Elegido: ${winners[0].label} (${pretty(winners[0].pctOfCast)} de los votos emitidos)`, winnerOptionId: winners[0].optionId };
      return winners.length > 1 ? { result: 'tie', notes: `Empate entre: ${winners.map((w) => w.label).join(', ')}` } : { result: 'rejected', notes: 'No se emitieron votos por ninguna opción' };
    }
    const f = favor.weightMicro, g = against.weightMicro;
    if (v.votingType === 'simple_majority') {
      const ok = c.eligibleMicro > 0 && f * 2 > c.eligibleMicro;
      return { result: ok ? 'approved' : (f > 0 && f === g ? 'tie' : 'rejected'), requiredPct: '>50', notes: `A favor ${pretty(favor.pctOfEligible)} de los coeficientes con derecho a voto presentes (mayoría simple: más del 50%)` };
    }
    if (v.votingType === 'coefficient_majority') return { result: c.totalMicro > 0 && f * 2 > c.totalMicro ? 'approved' : 'rejected', requiredPct: '>50', notes: `A favor ${pretty(favor.pctOfTotal)} del coeficiente total del conjunto (se requiere más del 50%)` };
    if (v.votingType === 'qualified_70') {
      const req = Number(v.requiredMajorityPct || 70);
      return { result: c.totalMicro > 0 && f * 100 >= c.totalMicro * req ? 'approved' : 'rejected', requiredPct: String(req), notes: `A favor ${pretty(favor.pctOfTotal)} del coeficiente total del conjunto (mayoría calificada: ${req}%)` };
    }
    return { result: f === c.totalMicro && c.totalMicro > 0 ? 'approved' : 'rejected', requiredPct: '100', notes: `A favor ${pretty(favor.pctOfTotal)} del coeficiente total del conjunto (unanimidad)` };
  }
  /** Resultados. La administración los ve siempre; los propietarios solo al cerrar. Nunca se expone quién votó por qué en votos secretos. */
  async results(ctx, id, { internal = false } = {}) {
    const v = await this.load(ctx, id);
    if (!internal && !isStaff(ctx) && v.status !== 'closed') throw E(403, 'RESULTS_NOT_PUBLIC', 'Los resultados se publican al cerrar la votación');
    const c = await this.compute(ctx, v);
    const out = v.status === 'closed' ? { result: v.result, notes: v.resultNotes } : { ...this.outcome(v, c), provisional: true };
    return { votingId: v.id, status: v.status, isSecret: v.isSecret, voteBasis: v.voteBasis, votingType: v.votingType,
      totals: { votes: c.votesCount, castWeight: c.coef ? fromMicro(c.castMicro) : String(c.votesCount), eligibleWeight: c.coef ? fromMicro(c.eligibleMicro) : String(c.eligibleMicro / SCALE), eligibleUnits: c.eligibleUnits,   // voto por unidad/persona: cuántas unidades/personas pueden votar
        ...(c.coef ? { totalCoefficient: fromMicro(c.totalMicro) } : {}) },
      options: c.rows.map(({ weightMicro, ...r }) => r), outcome: out };
  }

  async close(ctx, id) {
    const v = await this.load(ctx, id);
    if (v.status !== 'open') throw Conflict(`La votación está "${v.status}"`, 'NOT_OPEN');
    const c = await this.compute(ctx, v), a = c.a, q = await assemblies.quorum(ctx, a);
    const out = q.met ? this.outcome(v, c) : { result: 'no_quorum', notes: `Sin quórum al cierre (${q.rule}; presentes: ${q.presentPct}%)` };
    await v.update({ status: 'closed', closedAt: new Date(), result: out.result, resultNotes: out.notes, totalVotesCast: c.votesCount, totalCoefficientCast: c.coef ? fromMicro(c.castMicro) : String(c.votesCount) });
    let decisionId = null;
    if (out.result === 'approved' && v.votingType !== 'informative') {                 // lo aprobado queda como decisión con seguimiento
      const n = (await AssemblyDecision.count({ where: { assemblyId: v.assemblyId } })) + 1;
      const d = await AssemblyDecision.create({ complexId: ctx.complexId, assemblyId: v.assemblyId, votingId: v.id, decisionNumber: `${a.assemblyNumber}-D${n}`, status: 'pending',
        title: v.votingType === 'election' ? `${v.title}: ${out.notes}`.slice(0, 255) : `Aprobado: ${v.title}`.slice(0, 255), description: out.notes });
      decisionId = d.id;
    }
    return { voting: await this.get(ctx, id), results: await this.results(ctx, id), decisionId };
  }
  async cancel(ctx, id, reason) {
    const v = await this.load(ctx, id);
    if (!['draft', 'open'].includes(v.status)) throw Conflict(`La votación está "${v.status}"`, 'INVALID_TRANSITION');
    await v.update({ status: 'cancelled', result: 'pending', resultNotes: `Cancelada: ${reason}` });
    return this.get(ctx, id);
  }

  /** Quién ya votó y quién falta (nunca por quién votó). */
  async participation(ctx, id) {
    const v = await this.load(ctx, id);
    const atts = await AssemblyAttendance.findAll({ where: { assemblyId: v.assemblyId, checkedOutAt: null, hasVotingRight: true }, include: [{ model: Unit, as: 'unit', attributes: ['id', 'code'] }, { model: Person, as: 'attendeePerson', attributes: ['id', 'fullName'] }] });
    const voted = new Set((await Vote.findAll({ where: { votingId: id }, attributes: ['attendanceId'] })).map((x) => x.attendanceId));
    return { eligible: atts.length, voted: atts.filter((a) => voted.has(a.id)).length, pending: atts.filter((a) => !voted.has(a.id)).map((a) => ({ unit: a.unit.code, attendee: a.attendeePerson.fullName })) };
  }
  /** Votos nominales (solo votaciones NO secretas). */
  async votesList(ctx, id) {
    const v = await this.load(ctx, id);
    if (v.isSecret) throw E(403, 'SECRET_VOTING', 'Es una votación secreta: no se exponen los votos individuales');
    const votes = await Vote.findAll({ where: { votingId: id }, include: [{ model: Unit, as: 'unit', attributes: ['code'] }, { model: VotingOption, as: 'option', attributes: ['label'] }, { model: Person, as: 'castByPerson', attributes: ['fullName'] }], order: [['castAt', 'ASC']] });
    return votes.map((x) => ({ unit: x.unit.code, option: x.option.label, weight: x.coefficientWeight, isProxyVote: x.isProxyVote, castBy: x.castByPerson ? x.castByPerson.fullName : null, castAt: x.castAt }));
  }
}
module.exports = new VotingsService();
