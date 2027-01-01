# Guía de integración con Supabase

Este proyecto funciona **sin Supabase** para catálogo, reproducción, *Mi Lista*, *Seguir viendo*, búsqueda y descargas privadas en Android. Al conectar un proyecto de Supabase se habilitan las funciones comunitarias en todos los clientes:

| Función | Sin Supabase | Con Supabase |
| --- | --- | --- |
| Catálogo, reproducción HLS, búsqueda y *En Vivo* | Sí | Sí |
| *Mi Lista*, *Seguir viendo* y descargas privadas (Android) | Sí | Sí |
| Rankings **Top 10** y conteo diario de reproducciones | No | Sí |
| **Me gusta / No me gusta** en películas y series | Local | Sincronizado por RPC |
| **Comentarios e hilos con respuestas y reacciones** | Modo local | Público en tiempo real |
| Protección anti-spam **ALTCHA** (prueba de trabajo) | No aplica | Activa y obligatoria |

---

## Modelo de seguridad

- Todas las tablas viven en el esquema privado **`rtvc_private`** con **Row Level Security (RLS)** habilitado y sin políticas públicas directas.
- Los clientes **nunca** leen ni escriben tablas directamente: solo invocan funciones RPC `SECURITY DEFINER` expuestas en el esquema `public`.
- Los clientes **solo necesitan dos valores públicos**:
  - `OPENRTV_SUPABASE_URL` — debe cumplir `https://<ref>.supabase.co`
  - `OPENRTV_SUPABASE_PUBLISHABLE_KEY` — debe usar el formato moderno con prefijo **`sb_publishable_...`**
- Tanto [`core/build.gradle`](../core/build.gradle) como [`web/server.mjs`](../web/server.mjs) validan estrictamente ambos formatos. **Nunca** distribuyas la clave `service_role` ni la contraseña de PostgreSQL en ningún cliente ni repositorio.

---

## Inventario de migraciones SQL

Las 6 migraciones en [`supabase/migrations/`](migrations/) deben aplicarse en orden cronológico:

1. **`20270101010000_rtvc_tv.sql`**
   - Crea el esquema `rtvc_private` y las tablas `titles`, `daily_views`, `view_receipts` y `reactions`.
   - Expone las RPCs públicas `rtvc_record_view(p_title, p_day, p_viewer)`, `rtvc_rankings()` y `rtvc_reaction(p_title, p_voter, p_write, p_vote)`.
2. **`20270101010100_rtvc_tv_cleanup.sql`**
   - Habilita la extensión `pg_cron` y programa el trabajo diario `rtvc-prune-view-data` (`19 6 * * *`) para limpiar `view_receipts` con más de 1 día y `daily_views` con más de 45 días.
3. **`20270102010000_rtvc_comments.sql`**
   - Crea la tabla `rtvc_private.comments` y las RPCs base `rtvc_comments` y `rtvc_add_comment`.
4. **`20270103010000_rtvc_discussions.sql`**
   - Extiende `rtvc_private.comments` con hilos/respuestas y crea `rtvc_private.comment_reactions`.
   - Expone las RPCs `rtvc_discussion`, `rtvc_post_discussion` y `rtvc_react_to_comment`.
5. **`20270104010000_rtvc_altcha_comments.sql`**
   - Habilita `pgcrypto` en `extensions`.
   - Crea `rtvc_private.altcha_secrets` (genera automáticamente un secreto HMAC aleatorio de 32 bytes) y `rtvc_private.altcha_used_challenges` (evita reutilización de desafíos).
   - Expone `rtvc_altcha_challenge()` y `rtvc_post_discussion_verified(p_title, p_parent, p_viewer, p_request, p_body, p_altcha)`.
6. **`20270104010100_rtvc_require_altcha.sql`**
   - Revoca `EXECUTE` directo sobre `rtvc_post_discussion` y `rtvc_add_comment` para `PUBLIC`, `anon` y `authenticated`, garantizando que **toda** publicación de comentarios pase por verificación ALTCHA.

---

## Instalación en Supabase Cloud (paso a paso)

### 1. Crear el proyecto y habilitar extensiones
1. Crea un proyecto nuevo en [supabase.com](https://supabase.com/dashboard).
2. Ve a **Database → Extensions** y verifica que estén habilitadas:
   - `pgcrypto`
   - `pg_cron` (si tu plan o instancia no lo permite, revisa la sección de *Solución de problemas* más abajo).

### 2. Aplicar las migraciones

**Opción A — Con Supabase CLI (recomendado):**
```bash
supabase login
supabase link --project-ref TU_PROJECT_REF
supabase db push
```
*(El `PROJECT_REF` es el subdominio de `https://TU_PROJECT_REF.supabase.co`.)*

**Opción B — Manual desde el SQL Editor:**
1. Abre **SQL Editor** en tu panel de Supabase.
2. Copia y ejecuta cada archivo de `supabase/migrations/` en estricto orden numérico (`20270101010000` → `20270104010100`).

### 3. Obtener URL y clave publicable
1. Ve a **Project Settings → API Keys** (o **Data API**).
2. Copia:
   - **Project URL**: `https://TU_PROJECT_REF.supabase.co`
   - **Publishable key**: empieza por `sb_publishable_...`

> [!IMPORTANT]
> No uses la clave heredada `anon` (JWT que empieza por `eyJ...`) ni la clave secreta `service_role`. Este monorepo valida el prefijo `sb_publishable_`.

---

## Desarrollo local con Supabase CLI

Para probar migraciones en tu equipo con Docker:
```bash
supabase start
supabase db reset
```
Ten en cuenta que `core/build.gradle` y `web/server.mjs` exigen `https://<ref>.supabase.co` por seguridad; para probar los clientes compilados de extremo a extremo utiliza un proyecto de desarrollo en Supabase Cloud.

---

## Conectar cada cliente

### Android (`:mobile` y `:tv`)
Pasa las variables al compilar el APK o App Bundle:
```bash
OPENRTV_SUPABASE_URL="https://TU_PROJECT_REF.supabase.co" \
OPENRTV_SUPABASE_PUBLISHABLE_KEY="sb_publishable_TU_CLAVE" \
./build-apk.sh all
```
También puedes compilar módulos individuales (`mobile`, `tv`, `aab`, `aab-mobile`, `aab-tv`).

### Web y PWA (`web/`)
```bash
cp web/.env.example web/.env
```
Edita `web/.env`:
```env
OPENRTV_SUPABASE_URL=https://TU_PROJECT_REF.supabase.co
OPENRTV_SUPABASE_PUBLISHABLE_KEY=sb_publishable_TU_CLAVE
```
Luego ejecuta `bun run build && bun run start` dentro de `web/`. En la web, el servidor también expone `/api/comment-challenge` como proxy ligero hacia `rtvc_altcha_challenge`.

### Escritorio (`desktop/` — macOS, Windows, Linux)
Copia [`desktop/community.env.example`](../desktop/community.env.example) como `community.env` en el directorio de configuración del sistema:
- **macOS:** `~/Library/Application Support/com.openrtv.colombia.desktop/community.env`
- **Windows:** `%APPDATA%\com.openrtv.colombia.desktop\community.env`
- **Linux:** `${XDG_CONFIG_HOME:-~/.config}/com.openrtv.colombia.desktop/community.env`

Reinicia la app de escritorio para que cargue el archivo. La clave publicable **no** se empaqueta dentro del instalador.

---

## Verificar la integración con `curl`

Sustituye `TU_PROJECT_REF` y `sb_publishable_TU_CLAVE`:

```bash
# 1. Probar RPC de rankings
curl -sS -X POST "https://TU_PROJECT_REF.supabase.co/rest/v1/rpc/rtvc_rankings" \
  -H "apikey: sb_publishable_TU_CLAVE" \
  -H "Content-Type: application/json" \
  -d '{}'

# 2. Probar generación de desafío ALTCHA
curl -sS -X POST "https://TU_PROJECT_REF.supabase.co/rest/v1/rpc/rtvc_altcha_challenge" \
  -H "apikey: sb_publishable_TU_CLAVE" \
  -H "Content-Type: application/json" \
  -d '{}'
```
La segunda llamada debe devolver un JSON con `algorithm`, `challenge`, `maxnumber`, `salt` y `signature`.

---

## Mantenimiento y solución de problemas

- **Rotar el secreto HMAC de ALTCHA:** ejecuta en SQL Editor:
  ```sql
  UPDATE rtvc_private.altcha_secrets
  SET hmac_secret = encode(extensions.gen_random_bytes(32), 'hex')
  WHERE id = 1;
  ```
  Los desafíos pendientes expiran en 5 minutos y se regeneran automáticamente.
- **Error `OPENRTV_SUPABASE_PUBLISHABLE_KEY requires a Supabase publishable key`:** asegúrate de copiar la **Publishable Key** (`sb_publishable_...`), no el JWT `anon` ni `service_role`.
- **Error `OPENRTV_SUPABASE_URL requires the project's HTTPS Supabase URL`:** usa `https://TU_PROJECT_REF.supabase.co` sin rutas adicionales.
- **Error con `pg_cron` al ejecutar `20270101010100_rtvc_tv_cleanup.sql`:** habilita primero `pg_cron` en **Database → Extensions**. Si usas una instancia sin `pg_cron`, puedes omitir esa migración y programar la limpieza manualmente desde un job externo.
- **Comentarios ALTCHA rechazados por expiración (`captcha_invalid`):** cada desafío vence a los **5 minutos** y solo puede usarse una vez. Verifica que el reloj del dispositivo esté sincronizado.
- **Reacciones o comentarios deshabilitados en navegador:** en Web/PWA requieren **HTTPS** o `127.0.0.1`/`localhost` y almacenamiento local habilitado.
