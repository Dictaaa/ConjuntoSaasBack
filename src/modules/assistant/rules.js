'use strict';
/**
 * Bot de reglas: responde sin IA cuando Gemini no está configurado o se acabó el cupo gratuito.
 * Busca el tema de la base de conocimiento con más palabras clave en la pregunta y lo muestra en pantalla.
 */
const { topicsFor } = require('./knowledge');

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const GREETING = /^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|que tal|saludos)\b/;
const THANKS = /\b(gracias|muchas gracias|listo|perfecto|ok|vale)\b/;

const guideOf = (t) => (t.target || t.route || t.task ? { target: t.target ?? null, route: t.route ?? null, label: t.title, task: t.task ?? null } : null);

/**
 * @returns {{ reply: string, guide: object|null, suggestions: string[], startTour?: boolean }}
 */
function answer(text, area, ctx) {
  const topics = topicsFor(area, ctx);
  const q = norm(text);
  const suggestions = topics.filter((t) => t.id !== 'guia').slice(0, 4).map((t) => t.title);

  if (!q || (GREETING.test(q) && q.split(' ').length <= 4)) {
    return { reply: '¡Hola! Soy el asistente de Habirah. Pregúntame dónde está algo o cómo se hace, y te lo muestro en pantalla.', guide: null, suggestions };
  }
  if (THANKS.test(q) && q.split(' ').length <= 3) {
    return { reply: '¡Con gusto! Si necesitas algo más, aquí estoy.', guide: null, suggestions: [] };
  }

  let best = null;
  let bestScore = 0;
  for (const t of topics) {
    let score = 0;
    for (const k of t.keywords) {
      const kw = norm(k);
      if (q.includes(kw)) score += kw.includes(' ') ? 3 : 2;           // las frases pesan más que una palabra
      else if (kw.length > 4 && q.includes(kw.slice(0, -1))) score += 1; // plural/singular aproximado
    }
    if (norm(t.title) && q.includes(norm(t.title))) score += 3;
    if (score > bestScore) { best = t; bestScore = score; }
  }

  if (!best) {
    return {
      reply: 'No estoy seguro de haber entendido. Prueba con una de estas opciones o mira la guía completa de la aplicación.',
      guide: null, suggestions, startTour: true,
    };
  }
  return { reply: best.answer, guide: guideOf(best), suggestions: [], startTour: best.id === 'guia' };
}

module.exports = { answer, norm };
