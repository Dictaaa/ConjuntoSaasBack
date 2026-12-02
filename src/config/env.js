'use strict';
require('dotenv').config();
const { z } = require('zod');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  APP_URL: z.string().default('http://localhost:4200'),
  CORS_ORIGINS: z.string().default('*'),
  TRUST_PROXY: z.coerce.number().default(0),
  DATABASE_URL: z.string().min(1),
  DATABASE_ADMIN_URL: z.string().optional(),
  DB_POOL_MAX: z.coerce.number().default(10),
  DB_SSL: z.enum(['true', 'false']).default('false'),          // Supabase y casi todos los servicios en la nube exigen SSL
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET debe tener al menos 32 caracteres'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TTL_DAYS: z.coerce.number().default(30),
  BCRYPT_ROUNDS: z.coerce.number().default(12),
  DATA_ENC_KEY: z.string().min(1, 'DATA_ENC_KEY requerido (openssl rand -base64 32)'),
  ENABLE_JOBS: z.enum(['true', 'false']).default('false'),
  LOG_LEVEL: z.string().default('info'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Variables de entorno inválidas:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
module.exports = parsed.data;
