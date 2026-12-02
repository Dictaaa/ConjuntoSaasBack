'use strict';
const { BadRequest } = require('../core/errors');

/** validate({ body, query, params }) con esquemas zod. Reemplaza req.* por la versión validada/limpia. */
module.exports = (schemas) => (req, _res, next) => {
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const r = schemas[part].safeParse(req[part]);
    if (!r.success) {
      return next(BadRequest('Datos inválidos', r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))));
    }
    if (part === 'query') Object.defineProperty(req, 'query', { value: r.data, writable: true, configurable: true });
    else req[part] = r.data;
  }
  return next();
};
