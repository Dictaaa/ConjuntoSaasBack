# API – SaaS de administración de conjuntos residenciales

Node 20+ · Express · Sequelize · PostgreSQL 15+ (Supabase)

> **Este zip es el proyecto COMPLETO.** Reemplaza a todos los zips anteriores (`cambios-fase2` … `cambios-fase9`): no hay que mezclar nada.

## Puesta en marcha (Windows / PowerShell)

### 0. Necesitas
- **Node.js 20 o superior** (`node -v` te lo dice). Descárgalo de nodejs.org si no lo tienes.
- Tu proyecto de **Supabase** con su contraseña de base de datos (Supabase → *Project Settings → Database*; si la olvidaste, ahí mismo hay *Reset database password*).

### 1. Descomprime e instala
```powershell
cd ruta\donde\descomprimiste\saas-conjuntos-api
npm install
copy .env.example .env
```

### 2. Llena el archivo `.env` (ábrelo con el Bloc de notas o VS Code)
| Variable | Qué poner |
|---|---|
| `DATABASE_ADMIN_URL` | Tu URL de Supabase con tu clave real. Usuario `postgres.REFERENCIA`. |
| `DATABASE_URL` | La misma URL pero con usuario **`saas_app.REFERENCIA`** y una clave **nueva que inventas** (el paso 4 crea ese usuario). |
| `DB_SSL` | `true` (déjalo así). |
| `JWT_ACCESS_SECRET` | Ejecuta `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` y pega el resultado. |
| `DATA_ENC_KEY` | Ejecuta `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` y pega el resultado. |

Si una clave tiene símbolos, cámbialos en la URL: `@`→`%40`, `#`→`%23`, `/`→`%2F`, `:`→`%3A`, `?`→`%3F`, `%`→`%25`.
(Más fácil: usa en Supabase una clave solo con letras y números.)

### 3. Crea las tablas
```powershell
npm run db:init
```
Corre todo en una sola transacción: si algo falla no queda nada a medias y puedes repetirlo.

### 4. Crea el usuario de la API y cierra la seguridad
```powershell
npm run db:roles
```
Crea `saas_app` (sin permiso de saltarse el aislamiento entre conjuntos), le da solo lo necesario y **cierra el acceso público** que Supabase abre por defecto a tus tablas. Al final prueba la conexión real de la API.

### 5. Genera los modelos y carga el conjunto de demostración
```powershell
npm run models:generate
npm run seed:demo
```
`seed:demo` crea un conjunto de prueba con 10 viviendas y 3 usuarios (`admin@demo.co`, `guarda@demo.co`, `propietario@demo.co`; clave `Demo12345678`). Hace falta porque aún no existe la pantalla/API para crear empresas y conjuntos.

### 6. Arranca y verifica
```powershell
npm run dev
```
En **otra** terminal, en la misma carpeta:
```powershell
npm run smoke
```
Debe terminar con `✓ 16/16 comprobaciones correctas`. Si alguna falla, te dice cuál y por qué.

### 7. Úsala a mano (opcional)
```powershell
$r  = Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/v1/auth/login -ContentType 'application/json' -Body '{"email":"admin@demo.co","password":"Demo12345678"}'
$cx = $r.data.memberships[0].complex.id
$h  = @{ Authorization = "Bearer $($r.data.accessToken)"; 'X-Complex-Id' = $cx }
Invoke-RestMethod -Uri http://localhost:3000/api/v1/units -Headers $h
```
Casi todas las rutas necesitan el header **`X-Complex-Id`** (el conjunto activo) además del token.

## Problemas frecuentes
| Mensaje | Causa y solución |
|---|---|
| `Tenant or user not found` | En el pooler de Supabase el usuario lleva la referencia: `postgres.REFERENCIA` y `saas_app.REFERENCIA`. |
| `password authentication failed` | Clave mal escrita o con símbolos sin codificar (ver tabla del paso 2). |
| `SSL …` / `no pg_hba.conf entry` | Falta `DB_SSL=true` en `.env`. |
| `relation "…" does not exist` | No se ejecutó `npm run db:init`. |
| `permission denied for table …` | No se ejecutó `npm run db:roles` (o se ejecutó antes que `db:init`). |
| `Variables de entorno inválidas` | Falta `JWT_ACCESS_SECRET` (mín. 32 caracteres) o `DATA_ENC_KEY` (paso 2). |
| `EADDRINUSE` | El puerto 3000 está ocupado: cambia `PORT` en `.env`. |
| `db:init` se corta por tiempo en el puerto 6543 | Usa el *Session pooler* (puerto **5432**, mismo host) solo para `DATABASE_ADMIN_URL`. |

## Seguridad (importante con Supabase)
- Supabase publica las tablas del esquema `public` por una **API REST propia** accesible con la llave `anon`. `npm run db:roles` revoca ese acceso; además, en *Supabase → Project Settings → Data API* puedes **desactivar la Data API**, porque este proyecto usa su propia API.
- No pegues contraseñas ni `.env` en chats, correos ni repositorios. Si se filtra una, cámbiala en Supabase.
- `npm test` **crea y borra datos de prueba**: no lo ejecutes contra tu base real; solo contra una base desechable.
- `seed:demo` son datos de prueba: no los dejes en producción.
- Si necesitas reconstruir la base desde cero **y está vacía/nueva**, ejecuta esto en el *SQL Editor* de Supabase y repite desde el paso 3:
  ```sql
  DROP SCHEMA IF EXISTS app CASCADE;
  DROP SCHEMA public CASCADE; CREATE SCHEMA public;
  GRANT ALL ON SCHEMA public TO postgres; GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  ```

## Cómo viaja una petición
```
Request → authenticate (JWT + sesión vigente) → tenant (X-Complex-Id, membresía, suscripción, permisos)
        → authorize('permiso') → validate (zod) → transacción con aislamiento por conjunto (RLS) → respuesta
```

## Carpetas
`src/modules/<módulo>/` (validator · service · routes) · `src/core/` (base común) · `src/middlewares/` · `src/jobs/` (tareas programadas, `ENABLE_JOBS=true`) · `database/sql/` (esquema) · `scripts/` (db-init, db-setup-roles, seed-demo, smoke…) · `tests/`.

Módulos: auth, propiedades, personas, finanzas (facturación, pagos, mora), portería y visitantes, zonas comunes y reservas, comunicados y notificaciones, PQRS y encuestas, mantenimiento, asambleas y votaciones, RR. HH. y nómina.
**Pendiente:** administración de la plataforma (empresas, conjuntos, planes), usuarios y roles por API, documentos y archivos, convivencia, vehículos/parqueaderos/paquetes, finanzas complementarias, reportes.
