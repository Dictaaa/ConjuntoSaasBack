'use strict';
const { z } = require('zod');
const { Assembly, AssemblyAttendance, AssemblyProxy, Voting, VotingOption, AssemblyDecision } = require('../../models');

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const A = Assembly.rawAttributes;
// Esta fase cubre asambleas de propietarios. Las reuniones de consejo/comité (por número de miembros, no por coeficiente) quedan fuera.
const OWNER_TYPES = ['ordinary', 'extraordinary', 'non_face_to_face', 'second_call'];
const item = z.object({ title: z.string().trim().min(3).max(255), description: z.string().max(5000).nullable().optional(), requiresVote: z.boolean().default(false), presenterPersonId: uuid.nullable().optional() }).strict();

const base = z.object({
  assemblyType: z.enum(OWNER_TYPES), modality: z.enum(A.modality.type.values), title: z.string().trim().min(3).max(200), description: z.string().max(5000).nullable(),
  fiscalYear: z.coerce.number().int().min(2000).max(2100).nullable(), location: z.string().trim().max(255).nullable(), meetingUrl: z.string().url().max(500).nullable(),
  firstCallAt: z.coerce.date(), secondCallAt: z.coerce.date().nullable(),
  quorumRequiredPct: z.coerce.number().min(0).max(100),                                  // % de coeficientes para sesionar en primera convocatoria (por defecto "más del 50 %")
  presidentPersonId: uuid.nullable(), secretaryPersonId: uuid.nullable(), minutesDocumentId: uuid.nullable(), notes: z.string().max(5000).nullable(),
}).strict();
const callsOk = (b) => !b.firstCallAt || !b.secondCallAt || b.secondCallAt > b.firstCallAt;
const callsMsg = { message: 'La segunda convocatoria debe ser posterior a la primera', path: ['secondCallAt'] };

module.exports = {
  create: base.extend({ agenda: z.array(item).max(60) }).partial().required({ title: true, firstCallAt: true }).strict().refine(callsOk, callsMsg),
  update: base.partial().refine(callsOk, callsMsg),
  agenda: z.object({ items: z.array(item).min(1).max(60) }).strict(),
  convene: z.object({ notify: z.boolean().default(true) }).strict().default({}),
  reason: z.object({ reason: z.string().trim().min(3).max(500) }).strict(),
  query: z.object({ status: z.enum(A.status.type.values).optional(), assemblyType: z.enum(OWNER_TYPES).optional(), fiscalYear: z.coerce.number().int().optional() }),

  attendance: z.object({ unitId: uuid, attendeePersonId: uuid.optional(),   // el propietario que se registra a sí mismo puede omitirlo
    attendanceType: z.enum(AssemblyAttendance.rawAttributes.attendanceType.type.values).default('owner'), proxyId: uuid.nullable().optional(), isVirtual: z.boolean().default(false) }).strict(),
  votingRight: z.object({ hasVotingRight: z.boolean(), reason: z.string().trim().min(5).max(255) }).strict(),
  attendanceParams: z.object({ id: uuid, attId: uuid }),

  proxy: z.object({ unitId: uuid, grantorPersonId: uuid.optional(), proxyPersonId: uuid.optional(), proxyDocumentNumber: z.string().trim().min(3).max(30).optional(), validUntil: date.nullable().optional(), documentId: uuid.nullable().optional() }).strict(),
  proxyParams: z.object({ id: uuid, proxyId: uuid }),

  voting: z.object({
    title: z.string().trim().min(3).max(255), description: z.string().max(5000).nullable().optional(), agendaItemId: uuid.nullable().optional(),
    votingType: z.enum(Voting.rawAttributes.votingType.type.values).default('simple_majority'), voteBasis: z.enum(Voting.rawAttributes.voteBasis.type.values).default('coefficient'),
    requiredMajorityPct: z.coerce.number().gt(0).max(100).nullable().optional(), legalBasis: z.string().max(255).nullable().optional(), isSecret: z.boolean().default(false),
    options: z.array(z.object({ label: z.string().trim().min(1).max(200), description: z.string().max(1000).nullable().optional(), candidatePersonId: uuid.nullable().optional(),
      optionKind: z.enum(['choice', 'abstention', 'blank']).default('choice') }).strict()).max(40).optional(),
  }).strict(),
  vote: z.object({ optionId: uuid, unitIds: z.array(uuid).min(1).max(50).optional() }).strict(),
  manualVote: z.object({ attendanceId: uuid, optionId: uuid }).strict(),
  decision: z.object({ votingId: uuid.nullable().optional(), title: z.string().trim().min(3).max(255), description: z.string().max(5000).nullable().optional(),
    responsiblePersonId: uuid.nullable().optional(), responsibleUserId: uuid.nullable().optional(), dueDate: date.nullable().optional() }).strict(),
  decisionUpdate: z.object({ title: z.string().trim().min(3).max(255), description: z.string().max(5000).nullable(), responsiblePersonId: uuid.nullable(), responsibleUserId: uuid.nullable(),
    dueDate: date.nullable(), status: z.enum(AssemblyDecision.rawAttributes.status.type.values) }).partial().strict(),
  followup: z.object({ note: z.string().trim().min(3).max(5000), progressPct: z.coerce.number().int().min(0).max(100).optional() }).strict(),
  decisionQuery: z.object({ assemblyId: uuid.optional(), status: z.enum(AssemblyDecision.rawAttributes.status.type.values).optional(), overdue: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }),
};
