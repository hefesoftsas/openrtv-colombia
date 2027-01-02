# Despliegue de Open RTV Colombia PWA y Watch Party en Coolify

El despliegue automático ya está habilitado. Cuando un push a `main` pasa **CI web y Android**, GitHub Actions actualiza `pwa-production` al SHA aprobado y solicita el despliegue en Coolify. Coolify descarga el código de ese commit, lo compila con Bun y sirve la PWA y su API desde [openrtv.cloud.hefesoft.com](https://openrtv.cloud.hefesoft.com/). El workflow espera a que `/version.json` confirme el mismo SHA.

## Configuración

- En GitHub Actions, `OPENRTV_COOLIFY_AUTO_DEPLOY` está en `true` y `OPENRTV_COOLIFY_SERVICE` identifica el servicio **Open RTV Colombia API**.
- `OPENRTV_COOLIFY_DEPLOY_TOKEN` y `OPENRTV_COOLIFY_ORIGIN` se guardan como secretos de Actions. El token tiene permiso de despliegue para ese servicio.
- En Coolify, el servicio Compose usa [Dockerfile.coolify](../web/Dockerfile.coolify) como `dockerfile_inline` y expone internamente el puerto `4173`. Conserva las variables de entorno y el volumen `/app/push-data` al editarlo.

## Reintentar un despliegue

1. En [GitHub Actions](https://github.com/hefesoftsas/openrtv-colombia/actions/workflows/deploy-pwa.yml), abre la ejecución de **Desplegar PWA en Coolify** que corresponde al último commit de `main` con CI exitoso y selecciona **Re-run all jobs**.
2. Para recompilar manualmente la revisión que ya apunta `pwa-production`, abre **Open RTV Colombia API** en [Coolify](https://coolify.hefesoft.com/) y selecciona **Pull latest and restart**. El reinicio termina las sesiones activas de Watch Party porque se guardan en memoria.

## Verificación en producción

Compara el SHA publicado con la rama de despliegue. Se necesitan `gh` y `jq`.

```bash
set -euo pipefail
esperado=$(gh api repos/hefesoftsas/openrtv-colombia/git/ref/heads/pwa-production --jq '.object.sha')
publicado=$(curl -fsS --max-time 15 https://openrtv.cloud.hefesoft.com/version.json | jq -er '.revision')
test "$publicado" = "$esperado"
printf 'PWA publicada en %s\n' "$publicado"
```

Comprueba el preflight desde el origen de GitHub Pages. La respuesta debe incluir `204` y `Access-Control-Allow-Origin: *`.

```bash
curl -fsS --max-time 15 -X OPTIONS \
  -H 'Origin: https://hefesoftsas.github.io' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: content-type' \
  -D - -o /dev/null \
  https://openrtv.cloud.hefesoft.com/api/watch-party/rooms
```

Con Node.js 22, prueba la creación de una sala temporal, su enlace de invitación y la salida del anfitrión. La prueba verifica la API y la ruta de invitación. Para comprobar la sincronización y la voz WebRTC, abre una sala con dos clientes.

```bash
node --input-type=module - <<'JS'
import assert from 'node:assert/strict';

const base = 'https://openrtv.cloud.hefesoft.com';
const rooms = base + '/api/watch-party/rooms';
const request = (url, body) => fetch(url, {
  signal: AbortSignal.timeout(15_000),
  ...(body ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  } : {})
});

const created = await request(rooms, { name: 'Prueba de despliegue', client: 'web' });
assert.equal(created.status, 201, 'La API debe crear la sala');
const { code, peerId, token, roomUrl } = await created.json();
assert.ok(code && peerId && token, 'La API debe devolver la sesión de sala');

try {
  assert.equal(roomUrl, base + '/sala/' + code);
  const invite = await request(roomUrl);
  assert.equal(invite.status, 200, 'El enlace de invitación debe abrir');
  await invite.body?.cancel();
} finally {
  const left = await request(rooms + '/' + code + '/leave', { peerId, token });
  assert.equal(left.status, 200, 'La API debe registrar la salida');
}

console.log('Watch Party verificó creación, invitación y salida');
JS
```
