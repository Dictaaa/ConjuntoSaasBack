'use strict';
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const pinoHttp = require('pino-http');
const env = require('./config/env');
const logger = require('./config/logger');
const { adminQuery } = require('./config/database');
const { globalLimiter } = require('./middlewares/rateLimit');
const errorHandler = require('./middlewares/errorHandler');

const app = express();
app.set('trust proxy', env.TRUST_PROXY);
app.disable('x-powered-by');

app.use((req, res, next) => { req.id = req.get('x-request-id') || crypto.randomUUID(); res.setHeader('x-request-id', req.id); next(); });
app.use(pinoHttp({ logger, genReqId: (req) => req.id, customLogLevel: (_r, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info') }));
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

/** El navegador envía solo el origen (https://usuario.github.io), sin ruta ni "/" final: se normaliza cada entrada así. */
const toOrigin = (s) => { try { return new URL(s.trim()).origin; } catch { return s.trim().replace(/\/+$/, ''); } };
const allowedOrigins = env.CORS_ORIGINS.trim() === '*' ? null : new Set(env.CORS_ORIGINS.split(',').map(toOrigin).filter(Boolean));
const corsOptions = {
  origin: (origin, cb) => {
    if (!origin || !allowedOrigins || allowedOrigins.has(origin)) return cb(null, true);
    logger.warn({ origin, allowed: [...allowedOrigins] }, 'CORS: origen no permitido (revise CORS_ORIGINS)');
    return cb(null, false);
  },
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Complex-Id', 'X-Request-Id', 'X-File-Name'],
  exposedHeaders: ['Content-Disposition'],
  maxAge: 86400,
};
app.use(cors(corsOptions));
app.use(compression());
app.use(express.json({ limit: '1mb' }));
app.use(globalLimiter);

app.get('/health', async (_req, res) => {
  try { await adminQuery('SELECT 1'); res.json({ status: 'ok' }); } catch { res.status(503).json({ status: 'db_unavailable' }); }
});
app.use('/api/v1', require('./routes'));
app.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: `Ruta no encontrada: ${req.method} ${req.path}`, requestId: req.id } }));
app.use(errorHandler);

module.exports = app;
