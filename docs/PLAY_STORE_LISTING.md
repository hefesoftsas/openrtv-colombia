# Textos y Guía de Publicación — Google Play Console (`Open RTV Colombia`)

Documento listo para copiar y pegar en **Google Play Console** para las dos fichas de la aplicación (**Móvil/Tablet** y **Android TV**).

---

## 1. Resumen de artefactos y URLs

| Campo | Android Móvil / Tablet | Android TV / Google TV |
| --- | --- | --- |
| **Application ID** | `com.openrtv.colombia.mobile` | `com.openrtv.colombia.tv` |
| **Versión / versionCode** | `1.0.2` (`versionCode 3`) | `1.0.2` (`versionCode 2`) |
| **App Bundle firmado (con Supabase)** | `dist/openrtv-mobile-release.aab` | `dist/openrtv-tv-release.aab` |
| **Ícono (512×512)** | `dist/play-store/icon-512.png` | `dist/play-store/icon-512.png` |
| **Gráfico de funciones (1024×500)** | `dist/play-store/feature-graphic-1024x500.png` | `dist/play-store/feature-graphic-1024x500.png` |
| **Banner TV (640×360)** | — | Incluido en el `.aab` (`tv_banner.png`) |
| **Capturas limpias** | `dist/play-store/screenshots/phone-1-home.jpg`, `phone-2-live.jpg` (9:16, 1080×1920), `tablet-1-home.jpg` (16:10, 1200×750) | `dist/play-store/screenshots/tv-1-home.jpg`, `tv-2-live.jpg` (16:9, 1280×720) |
| **Política de privacidad** | `https://hefesoftsas.github.io/openrtv-colombia/privacidad.html` | `https://hefesoftsas.github.io/openrtv-colombia/privacidad.html` |
| **Sitio web** | `https://hefesoftsas.github.io/openrtv-colombia/` | `https://hefesoftsas.github.io/openrtv-colombia/` |
| **Soporte / Issues** | `https://github.com/hefesoftsas/openrtv-colombia/issues` | `https://github.com/hefesoftsas/openrtv-colombia/issues` |

> **Nota de compilación:** Los `.aab` para Google Play se compilan con Supabase habilitado únicamente para la versión de tienda (Top 10 comunitario, reacciones y comentarios con protección local **ALTCHA**). Los `.apk` públicos permanecen sin variables de Supabase integradas.

---

## 2. Ficha 1 — Android Móvil y Tablet (`com.openrtv.colombia.mobile`)

- **Categoría sugerida:** Reproductores y editores de video (*Video Players & Editors*) o Entretenimiento (*Entertainment*).
- **Etiquetas sugeridas:** Reproductor de video, Streaming, Código abierto, Multimedia, Televisión en vivo.
- **Nombre de la app** *(máx. 30 caracteres)*:
```text
Open RTV Colombia
```
- **Descripción breve** *(máx. 80 caracteres)*:
```text
Reproductor multimedia abierto y sin anuncios para fuentes y listas propias.
```
- **Descripción completa** *(máx. 4000 caracteres)*:
```text
Open RTV Colombia es un reproductor multimedia independiente y de código abierto (licencia Apache 2.0), diseñado para ofrecer una experiencia fluida, ligera y sin anuncios en teléfonos y tablets Android.

La aplicación NO incluye ni aloja catálogos propietarios de terceros precargados. Al abrirla por primera vez, tú eliges libremente qué fuente configurar: un catálogo libre Creative Commons para probarla al instante, un manifiesto JSON, un servidor CMS propio o una lista M3U.

FUNCIONES PRINCIPALES
• Reproducción nativa de alto rendimiento: impulsada por Media3 / ExoPlayer con soporte HLS y reproducción adaptativa.
• Descargas sin conexión dentro de la app: guarda títulos para verlos sin internet en el almacenamiento privado de la aplicación (nunca como archivos sueltos externos), con límite configurable entre 0.5 GB y 12 GB, cola de descargas y notificación persistente con pausa/reanudación.
• Picture-in-Picture (PiP) y segundo plano: continúa viendo mientras usas otras apps, sin interrupciones innecesarias.
• Envío a pantallas (Chromecast / Cast): descubre dispositivos compatibles en tu red Wi-Fi local y transmite con un toque.
• Información enriquecida de fuentes públicas: consulta sinopsis, reparto, dirección y calificaciones públicas (IMDb, Rotten Tomatoes y enlaces directos a Wikipedia).
• Modo Niños opcional: filtro visual para mostrar únicamente contenido marcado como infantil por la fuente configurada.
• Búsqueda rápida y por voz: encuentra títulos al instante mediante el reconocimiento de voz del sistema operativo.
• Interfaz adaptable: experiencia optimizada para orientación vertical, horizontal y tablets.
• Comunidad opcional (Top 10, reacciones y comentarios): participa con votos y comentarios públicos protegidos contra spam mediante ALTCHA (prueba de trabajo local sin rastreo ni CAPTCHAs de terceros).
• Configuración externa simplificada: añade o gestiona proveedores mediante enlaces profundos (openrtv://) desde el configurador web o directamente dentro de la app.

PRIVACIDAD Y TRANSPARENCIA
• Sin cuentas obligatorias ni registros.
• Sin SDKs de publicidad ni rastreadores de terceros.
• Todas las conexiones externas usan HTTPS cifrado.
• Proyecto abierto publicado en GitHub bajo licencia Apache 2.0.

Aviso: Open RTV Colombia es un reproductor independiente desarrollado por Hefesoft SAS. No está afiliado a ninguna entidad pública ni comercial ni proporciona contenido protegido por derechos de autor. Cada usuario es responsable de las fuentes o listas que decide configurar.
```
- **Notas de la versión `1.0.2`** *(máx. 500 caracteres)*:
```text
• Versión inicial de Open RTV Colombia para móviles y tablets Android.
• Asistente de configuración inicial con soporte para Catálogo libre (Creative Commons), listas M3U, manifiestos JSON y enlaces profundos desde el configurador web.
• Descargas privadas dentro de la app con límite configurable (0.5–12 GB) y notificación con pausa.
• Reproducción PiP, envío a Chromecast/Cast, búsqueda por voz y Modo Niños.
• Top 10, reacciones y comentarios comunitarios protegidos con ALTCHA.
```

---

## 3. Ficha 2 — Android TV / Google TV (`com.openrtv.colombia.tv`)

> **Recordatorio en Play Console:** en *Configuración avanzada → Factores de forma*, activa **Android TV**, sube el gráfico de funciones (`1024×500`) y las capturas 16:9 (`tv-home.jpg` y `tv-live.jpg`). El banner `640×360` ya va incluido en el `.aab`.

- **Categoría sugerida:** Reproductores y editores de video (*Video Players & Editors*) o Entretenimiento (*Entertainment*).
- **Nombre de la app** *(máx. 30 caracteres)*:
```text
Open RTV Colombia TV
```
- **Descripción breve** *(máx. 80 caracteres)*:
```text
Reproductor abierto para Android TV con control remoto y sin anuncios.
```
- **Descripción completa** *(máx. 4000 caracteres)*:
```text
Open RTV Colombia TV lleva una experiencia de reproducción limpia, rápida y sin anuncios a Android TV y Google TV, diseñada desde cero para pantalla grande y navegación con control remoto (D-pad).

Esta aplicación es un reproductor independiente y de código abierto (licencia Apache 2.0). NO incluye ni aloja catálogos propietarios de terceros precargados. Al iniciar, el asistente de 4 pasos te permite elegir tu propia fuente: un catálogo libre Creative Commons para probarla de inmediato, un manifiesto JSON, un servidor CMS o una lista M3U.

DISEÑADA PARA TELEVISOR
• Navegación 100% con control remoto (D-pad): enfoque claro, transiciones suaves y soporte completo del botón Atrás en todas las pantallas.
• Reproducción nativa fluida: motor Media3 / ExoPlayer con soporte HLS y cambio rápido entre señales en vivo y bajo demanda.
• Carrusel con vista previa: explora títulos destacados con vista previa directa antes de reproducir.
• Controles de reproducción profesionales: adelanta/retrocede con vista previa en línea de tiempo y reproducción automática del siguiente episodio.
• Panel de información de fuentes públicas: reparto, dirección, sinopsis y calificaciones públicas (IMDb, Rotten Tomatoes y Wikipedia).
• Búsqueda por voz: encuentra contenido sin escribir usando el micrófono del control remoto y el servicio del sistema.
• Configuración fácil sin escribir URLs largas: añade fuentes desde el configurador web externo mediante enlaces profundos (openrtv://) o con el teclado en pantalla.
• Modo Niños opcional y gestión sencilla de múltiples proveedores desde el menú Fuentes.
• Comunidad opcional: Top 10 y reacciones sincronizadas sin necesidad de crear cuenta ni iniciar sesión.

PRIVACIDAD Y TRANSPARENCIA
• Sin registro, sin correo y sin contraseñas.
• Sin publicidad ni rastreadores de terceros.
• Tráfico cifrado mediante HTTPS.
• Código abierto bajo licencia Apache 2.0.

Aviso: Open RTV Colombia TV es un reproductor independiente desarrollado por Hefesoft SAS. No está afiliado a ninguna entidad ni distribuye contenido protegido por derechos de autor. Cada usuario es responsable de las fuentes que decide configurar.
```
- **Notas de la versión `1.0.2`** *(máx. 500 caracteres)*:
```text
• Versión inicial de Open RTV Colombia para Android TV y Google TV.
• Asistente de 4 pasos optimizado para control remoto (D-pad) con Catálogo libre (Creative Commons), listas M3U y manifiestos JSON.
• Carrusel con vista previa, búsqueda por voz, siguiente episodio automático y panel de información pública (IMDb/Wikipedia).
• Gestión de proveedores desde Fuentes y soporte de enlaces profundos desde el configurador web.
```

---

## 4. Seguridad de los datos (*Data Safety*) — Compilación de tienda con Supabase

Como los `.aab` de tienda se compilan **con Supabase habilitado** para las funciones comunitarias opcionales, responde así en **Contenido de la app → Seguridad de los datos**:

1. **¿Tu app recopila o comparte alguno de los tipos de datos de usuario obligatorios?** → **Sí**
2. **¿Todos los datos de usuario que recopila tu app están cifrados en tránsito?** → **Sí** *(la app usa `usesCleartextTraffic="false"` y solicitudes HTTPS/TLS)*
3. **¿Ofreces un método para que los usuarios soliciten la eliminación de sus datos?** → **Sí** *(los usuarios pueden escribir a través de GitHub Issues en `https://github.com/hefesoftsas/openrtv-colombia/issues` y borrar datos locales desde los ajustes de Android; además no hay cuenta ni correo vinculado)*
4. **¿Tu app requiere crear una cuenta?** → **No**
5. **¿Incluye anuncios o SDKs de analítica de terceros?** → **No**

### Tipos de datos a marcar

| Categoría en Play Console | Tipo de dato | ¿Recopilado? | ¿Compartido? | ¿Opcional? | Finalidad |
| --- | --- | --- | --- | --- | --- |
| **Identificadores de dispositivo u otros IDs** | Identificadores de dispositivo u otros IDs *(ID anónimo generado localmente para limitar votos duplicados / anti-abuso en Supabase)* | **Sí** | **No** | **No** *(se usa al interactuar con funciones comunitarias)* | Funcionalidad de la app; Prevención de fraude, seguridad y cumplimiento |
| **Actividad en la app** | Interacciones en la app *(votos/reacciones y conteo agregado para Top 10)* | **Sí** | **No** | **Sí** *(solo cuando el usuario vota o reproduce títulos reportados al Top 10)* | Funcionalidad de la app |
| **Información personal / Mensajes** *(solo si deseas ser conservador por comentarios públicos en `:mobile`)* | Contenido generado por el usuario *(nombre opcional y texto del comentario público protegido con ALTCHA)* | **Sí** *(opcional)* | **No** | **Sí** *(solo si el usuario decide publicar un comentario)* | Funcionalidad de la app |
| **Audio** | Grabaciones de voz o sonido (`RECORD_AUDIO`) | **No** | **No** | — | *No se recopila: el permiso delega el audio únicamente al servicio de reconocimiento de voz del sistema operativo; la app no graba ni envía audio a servidores propios.* |

> **Nota:** En `com.openrtv.colombia.mobile`, `ACCESS_WIFI_STATE` y `CHANGE_WIFI_MULTICAST_STATE` se usan únicamente en la red local para descubrir dispositivos Cast/Chromecast (no salen datos de ubicación a ningún servidor).

---

## 5. Declaración de `FOREGROUND_SERVICE_DATA_SYNC` (solo `:mobile`)

En **Contenido de la app → Permisos de la app → Servicios en primer plano**, marca `DATA_SYNC` (`android:foregroundServiceType="dataSync"`) y usa esta justificación:

- **Español:**
```text
Open RTV Colombia utiliza FOREGROUND_SERVICE_DATA_SYNC únicamente en OfflineDownloadService cuando el usuario pulsa explícitamente el botón "Descargar" dentro de la app para guardar videos de forma privada en el almacenamiento interno (sin conexión y con límite configurable de 0.5 GB a 12 GB). El servicio muestra una notificación persistente con el porcentaje de progreso, el título activo y una acción directa para pausar o detener la descarga. No se ejecuta de forma oculta ni sin intervención del usuario, y finaliza automáticamente al completar, pausar o cancelar la cola.
```

- **English:**
```text
Open RTV Colombia uses FOREGROUND_SERVICE_DATA_SYNC exclusively in OfflineDownloadService when the user explicitly taps the "Download" button inside the app to cache videos privately in internal app storage for offline playback (configurable limit: 0.5 GB–12 GB). The service displays a persistent notification showing download progress, active title, and a Pause/Stop action. It never runs hidden or without explicit user initiation, and stops automatically once the queue completes, pauses, or is cancelled.
```

### Checklist del video corto (~15 s) que pide Google Play
1. Abrir la app **Open RTV Colombia** y entrar a un título del *Catálogo libre (Creative Commons)*.
2. Pulsar el botón **Descargar**.
3. Deslizar la barra de notificaciones mostrando el progreso activo de descarga y el botón **Pausar**.
4. Pulsar **Pausar** (o entrar a la pestaña *Descargas*) para evidenciar el control directo del usuario.
5. Subir el video como enlace público/no listado (YouTube o Google Drive con acceso para cualquier persona con el enlace).

---

## 6. Clasificación de contenido (IARC) y Público objetivo

- **Clasificación IARC:** selecciona categoría **Utilidad, productividad, comunicación u otro** o **Streaming/Multimedia** según corresponda; responde **No** a compras integradas, apuestas, violencia propia y contenido para adultos incluido por la app. Si la app muestra comentarios públicos moderados con ALTCHA (solo `:mobile`), indica **Sí** a *permite que los usuarios interactúen o intercambien contenido* y describe que no hay mensajería privada ni compartición de ubicación.
- **Público objetivo (Target Audience):** selecciona **13–15, 16–17 y 18+** (o **16+ / 18+**). **No** marques menores de 13 años como público principal para evitar requisitos adicionales de la *Política de Familias* (el *Modo Niños* es únicamente un filtro visual opcional dentro de la fuente elegida por el usuario adulto).
- **Anuncios:** selecciona **No, mi app no contiene anuncios**.

---

## 7. Acceso a la app y Notas para el revisor (Español + Inglés)

En **Contenido de la app → Acceso a la app**, selecciona **"Todas las funciones están disponibles sin acceso especial"** (no se requieren credenciales, correo ni teléfono) y pega las siguientes notas para el revisor:

- **Español:**
```text
Open RTV Colombia es un reproductor multimedia independiente y de código abierto (licencia Apache 2.0). No requiere cuenta, registro ni credenciales de inicio de sesión, y no incluye catálogos propietarios de terceros precargados.

Cómo probar la reproducción en menos de 60 segundos:
1. En el asistente inicial, acepta los términos y elige "Catálogo libre (Creative Commons)".
2. Confirma la configuración para cargar videos de dominio público / Creative Commons de prueba.
3. Selecciona cualquier título para probar reproducción HLS/MP4, controles de línea de tiempo, búsqueda, vista de reparto/metadatos y (en móvil) descargas offline privadas con notificación persistente.

En Android TV toda la navegación funciona con control remoto (D-pad y botón Atrás). Las funciones comunitarias opcionales (Top 10, reacciones y comentarios) usan protección anti-spam local ALTCHA sin rastreadores.
```

- **English:**
```text
Open RTV Colombia is an independent, open-source media player (Apache 2.0). No account, registration, or login credentials are required, and no proprietary third-party catalogs are preloaded.

How to test playback in under 60 seconds:
1. In the onboarding wizard, accept the terms and select "Catálogo libre (Creative Commons)".
2. Confirm setup to load public-domain / Creative Commons test videos.
3. Open any title to test HLS/MP4 playback, timeline scrubbing controls, search, cast/public metadata panel, and (on mobile) private in-app offline downloads with persistent progress notification.

On Android TV, all screens are fully navigable with the D-pad remote and Back button. Optional community features (Top 10, reactions, and comments) use local ALTCHA proof-of-work anti-spam without third-party trackers.
```
