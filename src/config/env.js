'use strict';
require('dotenv').config();
const { z } = require('zod');

/** Una variable vacía en el .env cuenta como no definida. */
const blank = (t) => z.preprocess((v) => (v === '' ? undefined : v), t);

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
  // Archivos (documentos, soportes): 'local' = carpeta del servidor (desarrollo); 'supabase' = Supabase Storage
  STORAGE_DRIVER: z.enum(['local', 'supabase']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('storage'),
  STORAGE_BUCKET: z.string().default('documents'),
  SUPABASE_URL: blank(z.string().url().optional()),
  SUPABASE_SERVICE_KEY: blank(z.string().optional()),
  UPLOAD_MAX_MB: z.coerce.number().min(1).max(100).default(20),
  // Asistente virtual: sin clave responde solo el bot de reglas. El modelo se puede cambiar sin tocar código.
  GEMINI_API_KEY: blank(z.string().optional()),
  GEMINI_MODEL: z.string().default('gemini-flash-latest'),
  // Correo (Resend). Sin clave no se envía nada: en desarrollo se registra en el log. El remitente debe ser de un
  // dominio verificado en Resend (habirah.com lo está); onboarding@resend.dev solo llega al dueño de la cuenta.
  RESEND_API_KEY: blank(z.string().optional()),
  MAIL_FROM: z.string().default('Habirah <no-reply@habirah.com>'),
  MAIL_REPLY_TO: blank(z.string().email().optional()),
}).superRefine((v, c) => {
  if (v.STORAGE_DRIVER === 'supabase' && (!v.SUPABASE_URL || !v.SUPABASE_SERVICE_KEY)) {
    c.addIssue({ code: 'custom', path: ['SUPABASE_URL'], message: 'STORAGE_DRIVER=supabase exige SUPABASE_URL y SUPABASE_SERVICE_KEY' });
  }
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Variables de entorno inválidas:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
module.exports = parsed.data;
