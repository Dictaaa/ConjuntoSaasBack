'use strict';
/**
 * Almacenamiento de archivos con dos controladores (env.STORAGE_DRIVER):
 *   local    → carpeta del servidor (env.STORAGE_LOCAL_DIR). Para desarrollo o servidores con disco persistente.
 *   supabase → Supabase Storage por su API HTTP (bucket privado env.STORAGE_BUCKET, clave service_role).
 * Las claves (storageKey) son rutas relativas: <complexId>/<año>/<mes>/<uuid>-<nombre>. Nada aquí decide permisos.
 */
const fs = require('fs/promises');
const path = require('path');
const env = require('../../config/env');

const root = path.resolve(process.cwd(), env.STORAGE_LOCAL_DIR);

/** Evita salir de la carpeta raíz con claves manipuladas. */
function localPath(key) {
  const p = path.resolve(root, key);
  if (!p.startsWith(root + path.sep)) throw new Error('Clave de almacenamiento inválida');
  return p;
}

const local = {
  provider: 'local',
  bucket: null,
  async put(key, buffer) {
    const p = localPath(key);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, buffer, { flag: 'wx' });
  },
  async get(key) {
    return fs.readFile(localPath(key));
  },
  async remove(key) {
    await fs.rm(localPath(key), { force: true });
  },
};

const objectUrl = (key) => `${env.SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/${encodeURIComponent(env.STORAGE_BUCKET)}/${key.split('/').map(encodeURIComponent).join('/')}`;
const auth = () => ({ Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, apikey: env.SUPABASE_SERVICE_KEY });

async function check(res, what) {
  if (res.ok) return res;
  const body = await res.text().catch(() => '');
  throw new Error(`Supabase Storage (${what}) respondió ${res.status}: ${body.slice(0, 200)}`);
}

const supabase = {
  provider: 'supabase',
  get bucket() { return env.STORAGE_BUCKET; },
  async put(key, buffer, mimeType) {
    await check(await fetch(objectUrl(key), { method: 'POST', headers: { ...auth(), 'Content-Type': mimeType || 'application/octet-stream', 'x-upsert': 'false' }, body: buffer }), 'subir');
  },
  async get(key) {
    const res = await check(await fetch(objectUrl(key), { headers: auth() }), 'descargar');
    return Buffer.from(await res.arrayBuffer());
  },
  async remove(key) {
    await check(await fetch(objectUrl(key), { method: 'DELETE', headers: auth() }), 'eliminar');
  },
};

const drivers = { local, supabase };
/** Controlador activo; `forProvider` lee un archivo guardado con otro controlador (si se cambió de local a supabase). */
module.exports = { storage: drivers[env.STORAGE_DRIVER], forProvider: (p) => drivers[p] || drivers[env.STORAGE_DRIVER] };
