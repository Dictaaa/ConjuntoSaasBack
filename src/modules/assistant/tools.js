'use strict';
/**
 * Herramientas del asistente. TODAS llaman a la propia API (loopback) con el token y el conjunto del usuario, así que
 * respetan exactamente sus permisos, el RLS, los límites del plan y las validaciones de cada módulo.
 *  - Consultas (kind 'read'): se ejecutan al momento y su resultado vuelve a la IA.
 *  - Acciones (kind 'write'): NO se ejecutan; generan una propuesta firmada que el usuario debe confirmar en el chat
 *    (POST /assistant/confirm). La IA nunca puede crear nada por su cuenta.
 */
const crypto = require('crypto');
const { z } = require('zod');
const env = require('../../config/env');

class ToolError extends Error {}

// ---------------------------------------------------------------------------------------------------------------
// Llamadas a la propia API con la identidad del usuario
// ---------------------------------------------------------------------------------------------------------------

async function api(req, method, path, body) {
  const res = await fetch(`http://127.0.0.1:${env.PORT}/api/v1${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      authorization: req.get('authorization') || '',
      'x-complex-id': req.get('x-complex-id') || '',
      'x-request-id': `${req.id}-ai`,
      // El limitador cuenta por la IP real del usuario, no por la del propio servidor
      'x-forwarded-for': req.ip || '',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ToolError(json?.error?.message || `No se pudo completar (${res.status})`);
  return json;
}

const can = (ctx, perm) => ctx.isPlatformAdmin || [].concat(perm).some((p) => ctx.permissions.has(p));

// ---------------------------------------------------------------------------------------------------------------
// Formato
// ---------------------------------------------------------------------------------------------------------------

const fmtDate = (d, tz) => new Intl.DateTimeFormat('es-CO', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d));
const fmtTime = (d, tz) => new Intl.DateTimeFormat('es-CO', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(d));
const fmtMoney = (v) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(Number(v) || 0);
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined && o?.[k] !== null).map((k) => [k, o[k]]));

const VISIT_TYPES = ['guest', 'delivery', 'service_provider', 'moving', 'contractor', 'external_worker', 'taxi_rideshare', 'official', 'other'];
const PQRS_TYPES = ['petition', 'complaint', 'claim', 'suggestion', 'damage_report', 'coexistence_report', 'administrative_request', 'document_request', 'compliment', 'other'];
const PQRS_LABELS = {
  petition: 'Petición', complaint: 'Queja', claim: 'Reclamo', suggestion: 'Sugerencia', damage_report: 'Reporte de daño',
  coexistence_report: 'Convivencia', administrative_request: 'Solicitud administrativa', document_request: 'Solicitud de documento',
  compliment: 'Felicitación', other: 'Otro',
};
const VISIT_LABELS = {
  guest: 'Invitado', delivery: 'Domicilio / entrega', service_provider: 'Servicio técnico', moving: 'Trasteo', contractor: 'Contratista',
  external_worker: 'Trabajador externo', taxi_rideshare: 'Taxi / transporte', official: 'Visita oficial', other: 'Otro',
};

/** Código legible de un inmueble (Torre 1 · 502). */
async function unitLabel(req, unitId) {
  const mine = await api(req, 'GET', '/me/units').catch(() => null);
  const u = mine?.data?.find((x) => x.id === unitId);
  if (u) return [u.building?.name, u.code].filter(Boolean).join(' · ');
  if (can(req.ctx, 'units.view')) {
    const r = await api(req, 'GET', `/units/${unitId}`).catch(() => null);
    if (r?.data) return [r.data.building?.name, r.data.code].filter(Boolean).join(' · ');
  }
  throw new ToolError('No encontré ese inmueble entre los tuyos.');
}

// ---------------------------------------------------------------------------------------------------------------
// Definiciones (esquema de Gemini: subconjunto de OpenAPI) y ejecución
// ---------------------------------------------------------------------------------------------------------------

const S = (description) => ({ type: 'STRING', description });
const I = (description) => ({ type: 'INTEGER', description });
const obj = (properties, required = []) => ({ type: 'OBJECT', properties, required });
const uuid = z.string().uuid();
const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Fecha inválida');

const TOOLS = [
  // ----------------------------- Consultas -----------------------------
  {
    name: 'mis_inmuebles', kind: 'read',
    description: 'Lista los inmuebles (apartamentos/casas) asociados al usuario, con su id. Úsala antes de reservar, autorizar visitas o consultar saldo.',
    parameters: obj({}),
    run: async (req) => (await api(req, 'GET', '/me/units')).data.map((u) => ({ id: u.id, codigo: u.code, torre: u.building?.name ?? null })),
  },
  {
    name: 'zonas_comunes', kind: 'read', permission: 'common_areas.view',
    description: 'Lista las zonas comunes del conjunto (salón, BBQ, piscina...) con su id, si requieren reserva, aprobación, tarifa y capacidad.',
    parameters: obj({}),
    run: async (req) => (await api(req, 'GET', '/common-areas?limit=100')).data
      .filter((a) => a.isActive !== false)
      .map((a) => pick(a, ['id', 'name', 'areaType', 'capacityMax', 'requiresReservation', 'requiresApproval', 'reservationFee', 'depositAmount', 'minBookingMinutes', 'maxBookingMinutes', 'minAdvanceHours', 'maxAdvanceDays'])),
  },
  {
    name: 'disponibilidad_zona', kind: 'read', permission: 'common_areas.view',
    description: 'Horario y franjas libres de una zona común en una fecha.',
    parameters: obj({ zonaId: S('id de la zona común'), fecha: S('Fecha YYYY-MM-DD') }, ['zonaId', 'fecha']),
    schema: z.object({ zonaId: uuid, fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
    run: async (req, a) => {
      const d = (await api(req, 'GET', `/common-areas/${a.zonaId}/availability?date=${a.fecha}`)).data;
      return { abierto: d.open, franjasLibres: (d.freeSlots || []).map((s) => ({ desde: s.from, hasta: s.to, horaDesde: s.localFrom, horaHasta: s.localTo })) };
    },
  },
  {
    name: 'mis_reservas', kind: 'read', permission: 'reservations.view',
    description: 'Últimas reservas de zonas comunes del usuario.',
    parameters: obj({}),
    run: async (req) => (await api(req, 'GET', '/reservations?limit=10&sort=startsAt:desc')).data.map((r) => ({
      zona: r.commonArea?.name, inicio: fmtDate(r.startsAt, req.ctx.timezone) + ' ' + fmtTime(r.startsAt, req.ctx.timezone),
      fin: fmtTime(r.endsAt, req.ctx.timezone), estado: r.status,
    })),
  },
  {
    name: 'estado_de_cuenta', kind: 'read', permission: 'invoices.view',
    description: 'Saldo pendiente, facturas abiertas y pagos recientes de un inmueble del usuario.',
    parameters: obj({ inmuebleId: S('id del inmueble (de mis_inmuebles)') }, ['inmuebleId']),
    schema: z.object({ inmuebleId: uuid }),
    run: async (req, a) => {
      const s = (await api(req, 'GET', `/finance/units/${a.inmuebleId}/statement`)).data;
      const r = s.receivable; // fila de v_unit_receivables (snake_case) o null si está al día
      return {
        saldoPendiente: fmtMoney(r?.total_balance ?? 0),
        saldoVencido: fmtMoney(r?.overdue_balance ?? 0),
        saldoAFavor: fmtMoney(s.creditBalance),
        facturasAbiertas: s.openInvoices.map((i) => ({ numero: i.invoiceNumber, vence: i.dueDate, total: fmtMoney(i.total), saldo: fmtMoney(i.balance), estado: i.status })),
        pagosRecientes: s.recentPayments.slice(0, 5).map((p) => ({ fecha: p.paymentDate, valor: fmtMoney(p.amount) })),
      };
    },
  },
  {
    name: 'mis_pqrs', kind: 'read', permission: 'pqrs.view',
    description: 'Últimas PQRS (peticiones, quejas, reclamos) del usuario y su estado.',
    parameters: obj({}),
    run: async (req) => (await api(req, 'GET', '/pqrs?limit=10&sort=createdAt:desc')).data.map((p) => pick(p, ['ticketNumber', 'subject', 'requestType', 'status', 'createdAt'])),
  },
  {
    name: 'mis_visitas', kind: 'read', permission: 'visitors.view',
    description: 'Últimas visitas autorizadas o registradas.',
    parameters: obj({}),
    run: async (req) => (await api(req, 'GET', '/visits?limit=10&sort=createdAt:desc')).data.map((v) => ({
      visitante: v.visitor?.fullName, tipo: v.visitType, estado: v.status, llegada: v.expectedArrival, inmueble: v.unit?.code,
    })),
  },

  // ----------------------------- Acciones (requieren confirmación) -----------------------------
  {
    name: 'crear_reserva', kind: 'write', permission: 'reservations.create',
    description: 'Propone una reserva de zona común. NO la crea: el usuario debe confirmarla en el chat. Verifica antes la disponibilidad.',
    parameters: obj({
      zonaId: S('id de la zona común'), inmuebleId: S('id del inmueble que reserva'),
      inicio: S('Inicio en ISO 8601 con zona horaria, ej. 2026-12-14T15:00:00-05:00'), fin: S('Fin en ISO 8601 con zona horaria'),
      asistentes: I('Número de asistentes (opcional)'), proposito: S('Motivo, ej. cumpleaños (opcional)'),
    }, ['zonaId', 'inmuebleId', 'inicio', 'fin']),
    schema: z.object({ zonaId: uuid, inmuebleId: uuid, inicio: iso, fin: iso, asistentes: z.coerce.number().int().min(1).max(10000).optional(), proposito: z.string().max(255).optional() })
      .refine((a) => Date.parse(a.fin) > Date.parse(a.inicio), 'El fin debe ser posterior al inicio'),
    propose: async (req, a) => {
      const tz = req.ctx.timezone;
      const area = (await api(req, 'GET', `/common-areas/${a.zonaId}`)).data;
      const unit = await unitLabel(req, a.inmuebleId);
      const lines = [
        ['Zona', area.name], ['Inmueble', unit], ['Fecha', fmtDate(a.inicio, tz)],
        ['Horario', `${fmtTime(a.inicio, tz)} – ${fmtTime(a.fin, tz)}`],
      ];
      if (a.asistentes) lines.push(['Asistentes', String(a.asistentes)]);
      if (a.proposito) lines.push(['Motivo', a.proposito]);
      if (Number(area.reservationFee) > 0) lines.push(['Tarifa', fmtMoney(area.reservationFee)]);
      if (Number(area.depositAmount) > 0) lines.push(['Depósito', fmtMoney(area.depositAmount)]);
      const notes = area.requiresApproval ? 'Quedará pendiente hasta que la administración la apruebe.' : null;
      return {
        title: 'Reservar zona común', lines, notes,
        request: { method: 'POST', path: '/reservations', body: { commonAreaId: a.zonaId, unitId: a.inmuebleId, startsAt: a.inicio, endsAt: a.fin, attendeesCount: a.asistentes ?? 1, purpose: a.proposito ?? null } },
        done: { message: area.requiresApproval ? 'Listo, tu reserva quedó registrada y pendiente de aprobación.' : 'Listo, tu reserva quedó registrada.', route: { portal: '/portal/reservas', admin: '/admin/zonas-comunes' } },
      };
    },
  },
  {
    name: 'autorizar_visita', kind: 'write', permission: 'visitors.create',
    description: `Propone autorizar una visita (genera el QR para portería). NO la crea: el usuario debe confirmarla. Tipos: ${VISIT_TYPES.join(', ')}.`,
    parameters: obj({
      inmuebleId: S('id del inmueble que recibe la visita'), nombre: S('Nombre completo del visitante'),
      documento: S('Número de documento del visitante'), tipoDocumento: S('CC, CE, TI, PA o NIT (por defecto CC)'),
      tipo: S('Tipo de visita (por defecto guest)'), llegada: S('Llegada esperada en ISO 8601 con zona horaria (opcional)'),
      placa: S('Placa del vehículo (opcional)'), motivo: S('Motivo (opcional)'),
    }, ['inmuebleId', 'nombre', 'documento']),
    schema: z.object({
      inmuebleId: uuid, nombre: z.string().trim().min(2).max(200), documento: z.string().trim().min(3).max(30),
      tipoDocumento: z.string().trim().toUpperCase().max(5).optional(), tipo: z.enum(VISIT_TYPES).optional(),
      llegada: iso.optional(), placa: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,15}$/).optional(), motivo: z.string().max(255).optional(),
    }),
    propose: async (req, a) => {
      const tz = req.ctx.timezone;
      const unit = await unitLabel(req, a.inmuebleId);
      const lines = [['Visitante', a.nombre], ['Documento', `${a.tipoDocumento || 'CC'} ${a.documento}`], ['Inmueble', unit], ['Tipo', VISIT_LABELS[a.tipo || 'guest']]];
      if (a.llegada) lines.push(['Llegada', `${fmtDate(a.llegada, tz)} ${fmtTime(a.llegada, tz)}`]);
      if (a.placa) lines.push(['Placa', a.placa]);
      if (a.motivo) lines.push(['Motivo', a.motivo]);
      return {
        title: 'Autorizar visita', lines, notes: 'Al confirmar se genera el código QR para portería.',
        request: { method: 'POST', path: '/visits', body: {
          unitId: a.inmuebleId, visitor: { documentType: a.tipoDocumento || 'CC', documentNumber: a.documento, fullName: a.nombre },
          visitType: a.tipo || 'guest', expectedArrival: a.llegada ?? null, vehiclePlate: a.placa ?? null, purpose: a.motivo ?? null,
        } },
        done: { message: 'Listo, la visita quedó autorizada. En "Visitantes" puedes compartir el código QR.', route: { portal: '/portal/visitantes', admin: '/admin/porteria', gate: '/gate/visitas' } },
      };
    },
  },
  {
    name: 'crear_pqrs', kind: 'write', permission: 'pqrs.create',
    description: `Propone radicar una PQRS. NO la crea: el usuario debe confirmarla. Tipos: ${PQRS_TYPES.join(', ')}.`,
    parameters: obj({
      tipo: S('Tipo de PQRS'), asunto: S('Asunto corto'), descripcion: S('Descripción clara de lo que pasa, en palabras del usuario'),
      inmuebleId: S('id del inmueble relacionado (opcional)'),
    }, ['tipo', 'asunto', 'descripcion']),
    schema: z.object({ tipo: z.enum(PQRS_TYPES), asunto: z.string().trim().min(3).max(255), descripcion: z.string().trim().min(3).max(5000), inmuebleId: uuid.optional() }),
    propose: async (req, a) => {
      const lines = [['Tipo', PQRS_LABELS[a.tipo]], ['Asunto', a.asunto], ['Descripción', a.descripcion]];
      if (a.inmuebleId) lines.push(['Inmueble', await unitLabel(req, a.inmuebleId)]);
      return {
        title: 'Radicar PQRS', lines, notes: null,
        request: { method: 'POST', path: '/pqrs', body: { requestType: a.tipo, subject: a.asunto, description: a.descripcion, unitId: a.inmuebleId ?? null } },
        done: { message: 'Listo, tu PQRS quedó radicada. Puedes seguir su respuesta en "PQRS".', route: { portal: '/portal/pqrs', admin: '/admin/pqrs' } },
      };
    },
  },
];

/** Herramientas que el usuario puede usar en esta área (la portería no consulta saldos ni reservas propias). */
function toolsFor(area, ctx) {
  const byArea = {
    portal: null, // todas
    admin: ['zonas_comunes', 'disponibilidad_zona', 'mis_reservas', 'crear_pqrs', 'mis_pqrs', 'autorizar_visita', 'mis_visitas', 'mis_inmuebles', 'crear_reserva'],
    gate: ['mis_visitas', 'autorizar_visita', 'zonas_comunes'],
  }[area];
  return TOOLS.filter((t) => (!byArea || byArea.includes(t.name)) && (!t.permission || can(ctx, t.permission)));
}

// ---------------------------------------------------------------------------------------------------------------
// Propuestas firmadas: lo que el usuario confirma es exactamente lo que se ejecuta
// ---------------------------------------------------------------------------------------------------------------

const PROPOSAL_TTL_MS = 15 * 60 * 1000;
const key = () => crypto.createHash('sha256').update(`assistant-proposal:${env.JWT_ACCESS_SECRET}`).digest();
const used = new Map(); // jti -> expira (una propuesta se ejecuta una sola vez)

function sign(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', key()).update(data).digest('base64url');
  return `${data}.${mac}`;
}

function verify(token, ctx) {
  const [data, mac] = String(token || '').split('.');
  if (!data || !mac) throw new ToolError('Propuesta inválida.');
  const expected = crypto.createHmac('sha256', key()).update(data).digest('base64url');
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) throw new ToolError('Propuesta inválida.');
  const p = JSON.parse(Buffer.from(data, 'base64url').toString());
  if (p.u !== ctx.userId || p.c !== ctx.complexId) throw new ToolError('Esta propuesta no es tuya.');
  if (Date.now() > p.x) throw new ToolError('La propuesta venció. Pídemela de nuevo.');
  const now = Date.now();
  for (const [j, exp] of used) if (exp < now) used.delete(j);
  if (used.has(p.j)) throw new ToolError('Esta acción ya se ejecutó.');
  used.set(p.j, p.x);
  return p;
}

function makeProposal(ctx, tool, proposal) {
  const token = sign({ j: crypto.randomUUID(), u: ctx.userId, c: ctx.complexId, x: Date.now() + PROPOSAL_TTL_MS, t: tool.name, r: proposal.request, d: proposal.done });
  return { token, action: tool.name, title: proposal.title, lines: proposal.lines.map(([label, value]) => ({ label, value })), notes: proposal.notes };
}

/** Ejecuta una propuesta confirmada por el usuario. */
async function execute(req, token, area) {
  const p = verify(token, req.ctx);
  try {
    await api(req, p.r.method, p.r.path, p.r.body);
  } catch (e) {
    used.delete(p.j); // no se ejecutó: puede reintentarla
    throw e;
  }
  return { message: p.d.message, route: p.d.route[area] ?? Object.values(p.d.route)[0] ?? null };
}

module.exports = { TOOLS, toolsFor, makeProposal, execute, ToolError, can };
