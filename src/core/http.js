'use strict';
const { runInTenant } = require('./transaction');

const ok = (data, meta) => ({ status: 200, body: meta ? { data, meta } : { data } });
const created = (data) => ({ status: 201, body: { data } });
const noContent = () => ({ status: 204 });

/**
 * Envuelve un handler: si la petición tiene contexto de conjunto (req.ctx) lo ejecuta dentro de la
 * transacción con RLS y RESPONDE DESPUÉS DEL COMMIT. El handler devuelve ok()/created()/noContent().
 */
const route = (handler) => async (req, res, next) => {
  try {
    const run = () => handler(req, res);
    const result = req.ctx ? await runInTenant({ ...req.ctx, ip: req.ip }, run) : await run();
    if (res.headersSent) return;
    if (!result || result.status === 204) return res.status(204).end();
    return res.status(result.status || 200).json(result.body);
  } catch (e) { return next(e); }
};
module.exports = { ok, created, noContent, route };
