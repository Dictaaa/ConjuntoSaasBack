'use strict';
/**
 * Asistente virtual: primero intenta con Gemini (function calling sobre las herramientas de tools.js); si la IA no
 * está disponible (sin clave, cupo gratuito agotado, error) o el usuario superó su límite de mensajes, responde el bot
 * de reglas. La respuesta puede traer: texto, un elemento a resaltar en pantalla (guide), una propuesta de acción
 * para confirmar (proposal) y la sugerencia de abrir la guía completa (startTour).
 */
const { z } = require('zod');
const gemini = require('./gemini');
const rules = require('./rules');
const { TOPICS, topicsFor } = require('./knowledge');
const { toolsFor, makeProposal, ToolError } = require('./tools');

const AREA_NAMES = { admin: 'la administración del conjunto', portal: 'el portal de residentes', gate: 'la pantalla de portería' };
const MAX_STEPS = 6;          // vueltas máximas modelo ↔ herramientas por mensaje
const HISTORY = 12;           // mensajes de la conversación que se envían a la IA

// Límite por usuario para cuidar el cupo gratuito: pasado el límite responde el bot de reglas (que no cuesta nada).
const USER_LIMIT = 20;
const USER_WINDOW_MS = 10 * 60 * 1000;
const usage = new Map(); // userId -> timestamps

function underLimit(userId) {
  const now = Date.now();
  const list = (usage.get(userId) || []).filter((t) => now - t < USER_WINDOW_MS);
  if (list.length >= USER_LIMIT) { usage.set(userId, list); return false; }
  list.push(now);
  usage.set(userId, list);
  if (usage.size > 5000) for (const [k, v] of usage) if (!v.some((t) => now - t < USER_WINDOW_MS)) usage.delete(k);
  return true;
}

const chatBody = z.object({
  area: z.enum(['admin', 'portal', 'gate']),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(2000) }).strict()).min(1).max(40),
}).strict().refine((b) => b.messages[b.messages.length - 1].role === 'user', { message: 'El último mensaje debe ser del usuario', path: ['messages'] });

const confirmBody = z.object({ token: z.string().min(20).max(20000), area: z.enum(['admin', 'portal', 'gate']) }).strict();

// ---------------------------------------------------------------------------------------------------------------

function systemPrompt(area, ctx) {
  const tz = ctx.timezone || 'America/Bogota';
  const now = new Intl.DateTimeFormat('es-CO', { timeZone: tz, dateStyle: 'full', timeStyle: 'short' }).format(new Date());
  const offset = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value.replace('GMT', '') || '-05:00';
  const topics = topicsFor(area, ctx).map((t) => `- [${t.id}] ${t.title}: ${t.answer}`).join('\n');
  return `Eres el asistente virtual de Habirah, una aplicación para administrar conjuntos residenciales en Colombia. Estás dentro de ${AREA_NAMES[area]}.
Hoy es ${now} (zona horaria ${tz}, UTC${offset}).

Cómo respondes:
- En español de Colombia, cálido y breve (2 a 4 frases). Sin markdown pesado.
- Solo hablas de la aplicación y de la vida en el conjunto. Si te piden otra cosa, dilo con amabilidad y ofrece ayuda con la app.
- Nunca inventes datos (saldos, horarios, reservas): consúltalos con las herramientas. Si una herramienta devuelve error, explícalo en palabras simples.
- Cuando expliques dónde está algo, llama a mostrar_en_pantalla con el tema correspondiente para resaltarlo.
- Si el usuario quiere aprender a usar la app en general, llama a iniciar_guia.
- Si pregunta cómo se hace algo (facturar, reservar, autorizar una visita…), explícalo en pocas palabras y llama a mostrar_en_pantalla con ese tema: la app le ofrecerá el tutorial "Hazlo conmigo", que lo acompaña paso a paso en la pantalla real, y la guía con imágenes del Centro de ayuda.

Acciones (reservas, visitas, PQRS):
- Reúne primero los datos que falten preguntando de forma concreta. Usa mis_inmuebles para saber sus inmuebles; si tiene uno solo, úsalo sin preguntar.
- Para reservas, consulta zonas_comunes y disponibilidad_zona antes de proponer, y usa fechas ISO 8601 con zona horaria (UTC${offset}).
- Las herramientas de acción solo PROPONEN: el usuario verá una tarjeta con los datos y los botones Confirmar o Cancelar. Después de proponer, dile que revise y confirme abajo. Nunca digas que algo quedó hecho: eso solo pasa cuando el usuario confirma.
- Si no tiene permiso para algo (la herramienta no existe para él), indícale a quién acudir (la administración).

Temas de la aplicación que puedes mostrar (usa el id en mostrar_en_pantalla):
${topics || '- (ninguno)'}`;
}

/** Herramientas locales de la interfaz (no llaman a la API). */
function uiTools(area, ctx) {
  const ids = topicsFor(area, ctx).map((t) => t.id);
  return [
    {
      name: 'mostrar_en_pantalla',
      description: `Resalta en la pantalla del usuario dónde está una sección. Temas válidos: ${ids.join(', ')}.`,
      parameters: { type: 'OBJECT', properties: { tema: { type: 'STRING', description: 'id del tema' } }, required: ['tema'] },
    },
    {
      name: 'iniciar_guia',
      description: 'Abre el recorrido guiado completo de la aplicación para esta área.',
      parameters: { type: 'OBJECT', properties: {} },
    },
  ];
}

const textOf = (content) => content.parts.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('').trim();

async function aiChat(req, area, messages) {
  const ctx = req.ctx;
  const tools = toolsFor(area, ctx);
  const byName = new Map(tools.map((t) => [t.name, t]));
  const declarations = [...tools.map(({ name, description, parameters }) => ({ name, description, parameters })), ...uiTools(area, ctx)];
  const system = systemPrompt(area, ctx);
  const contents = messages.slice(-HISTORY).map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] }));
  // La conversación debe empezar por el usuario
  while (contents.length && contents[0].role !== 'user') contents.shift();

  const out = { reply: '', guide: null, proposal: null, startTour: false, suggestions: [] };

  for (let step = 0; step < MAX_STEPS; step++) {
    const content = await gemini.generate({ system, contents, tools: declarations });
    contents.push(content); // tal cual (incluye las firmas de razonamiento que Gemini exige de vuelta)
    const calls = content.parts.filter((p) => p.functionCall);
    if (!calls.length) {
      out.reply = textOf(content);
      break;
    }
    const responses = [];
    for (const { functionCall: fc } of calls) {
      const response = await runTool(req, area, fc, byName, out);
      responses.push({ functionResponse: { ...(fc.id ? { id: fc.id } : {}), name: fc.name, response } });
    }
    contents.push({ role: 'user', parts: responses });
  }

  if (!out.reply) {
    out.reply = out.proposal ? 'Revisa los datos y confirma abajo si todo está bien.' : 'Listo. ¿Te ayudo con algo más?';
  }
  return out;
}

async function runTool(req, area, fc, byName, out) {
  const args = fc.args || {};
  try {
    if (fc.name === 'mostrar_en_pantalla') {
      const t = topicsFor(area, req.ctx).find((x) => x.id === args.tema);
      if (!t) return { error: 'Tema no disponible para este usuario' };
      out.guide = { target: t.target ?? null, route: t.route ?? null, label: t.title, task: t.task ?? null };
      return { ok: true, mostrado: t.title };
    }
    if (fc.name === 'iniciar_guia') {
      out.startTour = true;
      return { ok: true };
    }
    const tool = byName.get(fc.name);
    if (!tool) return { error: 'Herramienta no disponible para este usuario' };
    const parsed = tool.schema ? tool.schema.safeParse(args) : { success: true, data: args };
    if (!parsed.success) return { error: `Datos incompletos o inválidos: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'datos'}: ${i.message}`).join('; ')}` };
    if (tool.kind === 'read') return { resultado: await tool.run(req, parsed.data) };
    const proposal = await tool.propose(req, parsed.data);
    out.proposal = makeProposal(req.ctx, tool, proposal);
    return { estado: 'propuesta_enviada_al_usuario_para_confirmar', resumen: proposal.lines.map(([l, v]) => `${l}: ${v}`).join(' | ') };
  } catch (e) {
    if (e instanceof ToolError) return { error: e.message };
    throw e;
  }
}

// ---------------------------------------------------------------------------------------------------------------

async function chat(req, body) {
  const { area, messages } = body;
  const last = messages[messages.length - 1].text;
  if (gemini.enabled() && underLimit(req.ctx.userId)) {
    try {
      return { mode: 'ai', ...(await aiChat(req, area, messages)) };
    } catch (e) {
      if (!(e instanceof gemini.AiUnavailable)) throw e;
    }
  }
  return { mode: 'rules', proposal: null, ...rules.answer(last, area, req.ctx) };
}

module.exports = { chat, chatBody, confirmBody, systemPrompt, TOPICS };
