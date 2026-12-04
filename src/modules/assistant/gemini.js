'use strict';
/**
 * Cliente mínimo de Gemini (REST generateContent con function calling), sin dependencias: usa fetch de Node.
 * Si falla por cualquier motivo (sin clave, cupo gratuito agotado, modelo retirado, red), lanza AiUnavailable y el
 * asistente pasa al bot de reglas. Tras un 429 se pausa la IA un rato para no seguir gastando intentos.
 */
const env = require('../../config/env');
const logger = require('../../config/logger');

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const TIMEOUT_MS = 25_000;

class AiUnavailable extends Error {}

let pausedUntil = 0;

const enabled = () => !!env.GEMINI_API_KEY && Date.now() >= pausedUntil;

/** Segundos que pide esperar Google en un 429 (RetryInfo.retryDelay = "37s"), o 60 por defecto. */
function retryDelaySec(body) {
  const info = (body?.error?.details || []).find((d) => String(d['@type'] || '').endsWith('RetryInfo'));
  const s = parseInt(String(info?.retryDelay || ''), 10);
  return Number.isFinite(s) && s > 0 ? Math.min(s, 3600) : 60;
}

/**
 * Una llamada a generateContent.
 * @param {{ system: string, contents: object[], tools: object[] }} req
 * @returns {Promise<object>} el `content` del primer candidato ({ role: 'model', parts: [...] })
 */
async function generate({ system, contents, tools }) {
  if (!enabled()) throw new AiUnavailable('IA no disponible');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  let body;
  try {
    res = await fetch(`${BASE}/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        tools: tools.length ? [{ functionDeclarations: tools }] : undefined,
        toolConfig: tools.length ? { functionCallingConfig: { mode: 'AUTO' } } : undefined,
        generationConfig: { maxOutputTokens: 1024 },
      }),
    });
    body = await res.json().catch(() => null);
  } catch (e) {
    logger.warn({ err: e.message }, 'Asistente: Gemini no respondió');
    throw new AiUnavailable('Sin respuesta de Gemini');
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 429) {
    const wait = retryDelaySec(body);
    pausedUntil = Date.now() + wait * 1000;
    logger.warn({ wait }, 'Asistente: cupo de Gemini agotado, se usa el bot de reglas');
    throw new AiUnavailable('Cupo agotado');
  }
  if (!res.ok) {
    logger.warn({ status: res.status, error: body?.error?.message }, 'Asistente: error de Gemini');
    // Clave inválida o modelo inexistente no se arreglan solos: pausa larga para no repetir el error en cada mensaje.
    if (res.status === 400 || res.status === 403 || res.status === 404) pausedUntil = Date.now() + 10 * 60 * 1000;
    throw new AiUnavailable(`Gemini ${res.status}`);
  }
  const content = body?.candidates?.[0]?.content;
  if (!content?.parts?.length) {
    logger.warn({ finishReason: body?.candidates?.[0]?.finishReason, block: body?.promptFeedback?.blockReason }, 'Asistente: Gemini sin contenido');
    throw new AiUnavailable('Respuesta vacía');
  }
  return { role: 'model', parts: content.parts };
}

module.exports = { generate, enabled, AiUnavailable };
