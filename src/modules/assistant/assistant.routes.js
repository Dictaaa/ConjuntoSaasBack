'use strict';
/**
 * /assistant — asistente virtual del conjunto (JWT + X-Complex-Id, como el resto de rutas de conjunto).
 *   POST /assistant/chat     { area, messages } → { mode: 'ai'|'rules', reply, guide, proposal, startTour, suggestions }
 *   POST /assistant/confirm  { token, area }    → ejecuta la acción que el usuario confirmó → { message, route }
 *
 * No usa route() de core/http a propósito: ese envoltorio abre una transacción de BD durante todo el handler, y aquí
 * el handler espera a Gemini y llama a la propia API (que abre sus propias transacciones).
 */
const express = require('express');
const validate = require('../../middlewares/validate');
const { BadRequest } = require('../../core/errors');
const svc = require('./assistant.service');
const { execute, ToolError } = require('./tools');

const r = express.Router();

const handle = (fn) => async (req, res, next) => {
  try { res.json({ data: await fn(req) }); } catch (e) { next(e); }
};

r.post('/chat', validate({ body: svc.chatBody }), handle((req) => svc.chat(req, req.body)));

r.post('/confirm', validate({ body: svc.confirmBody }), handle(async (req) => {
  try {
    return await execute(req, req.body.token, req.body.area);
  } catch (e) {
    if (e instanceof ToolError) throw BadRequest(e.message);
    throw e;
  }
}));

module.exports = r;
