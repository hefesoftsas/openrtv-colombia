# Open RTV Colombia Web

Desde la raíz del repositorio, con Bun 1.5 o posterior y Node.js 22 o posterior:

```sh
cd web
bun install --frozen-lockfile
bun run build
bun run start
```

Abre http://127.0.0.1:4173. Bun genera la compilación en `web/build/` con JavaScript y CSS minificados y variantes Brotli y gzip. Node sirve esa compilación por HTTP/2 cuando hay TLS. Repite `bun run build` después de editar los archivos web. El servidor reutiliza el catálogo y las fichas de la aplicación móvil. El reproductor usa HLS nativo si está disponible y HLS.js en otros navegadores compatibles.

Para habilitar un catálogo CMS opcional en servidor, configura `OPENRTV_WEB_CMS_URL`, `OPENRTV_WEB_HLS_TEMPLATE`, `OPENRTV_WEB_ARTWORK_ORIGIN` y `OPENRTV_WEB_PROVIDER_NAME` en `web/.env`. Para habilitar comentarios, reacciones y rankings, copia `web/.env.example` a `web/.env` y configura `OPENRTV_SUPABASE_URL` y `OPENRTV_SUPABASE_PUBLISHABLE_KEY` (consulta la [guía completa de Supabase](../supabase/README.md)). La clave publicable se entrega al navegador. El servidor no necesita una clave secreta ni la contraseña de la base de datos.

Para servirlo en otro equipo, configura `OPENRTV_WEB_HOST` y `PORT` y termina TLS en el proxy de tu entorno o configura `OPENRTV_WEB_TLS_CERT` y `OPENRTV_WEB_TLS_KEY` con las rutas del certificado y la clave del servidor. Las reacciones de la comunidad y la publicación requieren HTTPS o una dirección de bucle local, además de almacenamiento local habilitado. Mi Lista y el progreso se guardan en el navegador. El voto comunitario del navegador y el del televisor usan identificadores independientes.

ALTCHA valida cada comentario y respuesta en Supabase. Aplica las migraciones de ALTCHA y actualiza las aplicaciones Android antes de usar versiones antiguas para publicar. El widget usa desafíos de un solo uso y no requiere claves de otro proveedor.

## Red interna en macOS

Desde la raíz del repositorio, compila el cliente web.

```sh
cd web
bun install --frozen-lockfile
bun run build
```

Configura `OPENRTV_WEB_HOST` con la interfaz de red local y `PORT` con el puerto del servicio en `web/.env.lan`. Para servir HTTPS directamente, añade las rutas `OPENRTV_WEB_TLS_CERT` y `OPENRTV_WEB_TLS_KEY`. Conserva las claves privadas en el servidor. Si ejecutas el servicio desde otro directorio, copia `build/`, `server.mjs` y `catalog-server.mjs` juntos.

Desde `web/` o desde el directorio de servicio, inicia o reinicia Node con este comando.

```sh
node --env-file=.env.lan server.mjs
```

Los comentarios y reacciones usan Supabase y la reproducción usa las fuentes configuradas, por lo que los dispositivos necesitan conexión a Internet.

## Controles por pantalla

La navegación usa una barra inferior en teléfono y un menú lateral desde 768 px. Toca la imagen del video para pausarlo o reanudarlo. En los controles puedes volver o avanzar 10 segundos, cambiar de capítulo y entrar a pantalla completa. **Más controles** reúne las acciones secundarias. Los subtítulos aparecen cuando el video ofrece una pista.

Los comentarios se abren en una hoja desplazable en pantallas angostas o bajas y en un panel lateral cuando hay espacio. Cambiar el tamaño de la ventana con el panel abierto conserva el video y su posición. Con teclado puedes usar Tab y las flechas para mover el foco, Enter para activar un control y Escape para cerrar los comentarios o la ficha. Un mando puede usar las flechas cuando el navegador las entrega como eventos de teclado.

Al terminar un capítulo, el reproductor ofrece el siguiente con una cuenta regresiva que puedes cancelar. La búsqueda por voz, la ventana flotante y el envío a un televisor aparecen cuando el navegador ofrece esas capacidades.

### Matriz verificada

| Formato | Resoluciones probadas en Chrome |
| --- | --- |
| Móvil vertical | 320×568, 390×844, 430×932 |
| Móvil horizontal | 568×320, 844×390, 932×430 |
| Tablet | 768×1024, 1024×768 |
| Escritorio y pantalla grande | 1280×720, 1920×1080, 2560×1440 |

En cada tamaño se comprobó la búsqueda, la ficha y el ajuste del reproductor y de los comentarios sin desbordamiento horizontal ni pérdida de posición al redimensionar. Se verificaron HLS, el cambio de capítulo, el foco con flechas, la pantalla completa y el reto ALTCHA en sesiones táctil y de escritorio. Se usó una pista WebVTT de prueba para comprobar la activación de subtítulos. También se comprobó que Chrome ofrece la instalación PWA y que el catálogo se reabre sin conexión tras la primera visita.

Se compiló y verificó la app Desktop en macOS con Apple Silicon. Con WebKit y el servidor integrado se comprobó la búsqueda, ALTCHA y HLS, y se redujo una ventana de 1000 a 500 px sin perder la posición del video. Los tamaños táctiles y las flechas se probaron mediante emulación de navegador. La validación específica de dispositivos físicos y de las ventanas nativas de Windows y Linux queda pendiente.

Lighthouse en la red interna registró 91–93 en rendimiento móvil y 99 en escritorio. En ambos obtuvo 100 en accesibilidad y buenas prácticas. La carga de la portada remota fue el mayor componente del tiempo de renderizado en móvil. El SEO marcó 66 por la política de no indexación del despliegue interno.

## Instalar como PWA

### VPS y portal de descargas

El servicio Open RTV de Coolify contiene la PWA y la API en el mismo contenedor. [Abre la aplicación en la VPS](https://openrtv.cloud.hefesoft.com/). El proxy HTTPS envía el tráfico al puerto interno `4173` y `OPENRTV_WEB_PUBLIC_ORIGIN` fija el dominio canónico. El servicio compila el código en la VPS y conserva su volumen de notificaciones.

Después de que pase el CI de cada push a `main`, GitHub Actions mueve la rama `pwa-production` al último SHA aprobado. El workflow solicita el despliegue autenticado y espera a que [la versión en producción](https://openrtv.cloud.hefesoft.com/version.json) coincida con ese SHA. Los instaladores siguen su workflow de tags.

En GitHub Actions, el despliegue se habilita con la variable `OPENRTV_COOLIFY_AUTO_DEPLOY=true` y usa `OPENRTV_COOLIFY_SERVICE` para identificar el servicio. El token con permiso de despliegue y la dirección de origen se guardan en `OPENRTV_COOLIFY_DEPLOY_TOKEN` y `OPENRTV_COOLIFY_ORIGIN` como secretos. En Coolify, usa [Dockerfile.coolify](Dockerfile.coolify) como `dockerfile_inline` del servicio Compose existente. Coolify lee el SHA de `pwa-production`, descarga el archivo fuente exacto y lo compila con Bun. Conserva el nombre del servicio, sus variables y el volumen `/app/push-data`.

Configura en Coolify las variables del catálogo y de Supabase. La PWA utiliza el catálogo configurado en el servidor al abrirse por primera vez. Desde **Fuentes** se puede cambiar a complementos propios y volver al catálogo predeterminado. Las consultas de catálogo inicial, IMDb, Rotten Tomatoes y ALTCHA tienen endpoints en la VPS. Supabase presta el servicio de comunidad y cada proveedor entrega sus propios medios.

GitHub Pages publica el portal de descargas. Puede servir la copia de la PWA en `/openrtv-colombia/app/` para instalaciones anteriores mediante la variable de repositorio `OPENRTV_WEB_BACKEND_ORIGIN` y `OPENRTV_WEB_PAGES_ORIGIN=https://hefesoftsas.github.io` en la VPS. Los complementos, Mi Lista y el progreso guardados en el navegador pertenecen al dominio donde se crearon.

Para comprobar el despliegue, sigue **Abrir app web** desde el portal. Verifica la instalación, abre una ficha, prueba el reproductor, cambia de fuente y completa el reto ALTCHA en comentarios. Las fuentes que el usuario añada necesitan HTTPS y permitir acceso desde el navegador.

Abre la web por HTTPS con el certificado de la red local ya confiable. Usa **Instalar Open RTV Colombia** cuando el navegador lo ofrezca. En iPhone o iPad, abre la página en Safari y usa **Compartir → Añadir a pantalla de inicio**.

Después de la primera visita, la PWA guarda la interfaz, el catálogo reciente y una selección de portadas consultadas. En el dominio principal, usa **Descargar** en la ficha y espera a que termine. Luego entra a **Descargas** para reproducir películas, capítulos y audio guardados. Puedes guardar archivos directos o video HLS bajo demanda cuando la fuente permite la descarga desde el navegador. Mi Lista también se puede abrir sin conexión.

Las descargas se guardan en IndexedDB, con un límite configurable de hasta 12 GB. La cuota del navegador puede ser menor. La aplicación pide almacenamiento persistente al iniciar una descarga y muestra el espacio disponible estimado cuando el navegador lo informa. La cola se conserva al cerrar la PWA y continúa al reabrirla o recuperar la conexión. Las descargas HLS reutilizan los segmentos guardados. Las que pausas manualmente se pueden reanudar desde **Descargas**.

## SEO y fichas públicas

El despliegue interno y la app de escritorio indican a los buscadores que no indexen sus páginas. En un despliegue público propio, configura `OPENRTV_WEB_PUBLIC_ORIGIN` con el origen HTTPS del dominio autorizado. Ese modo activa URLs canónicas, `robots.txt`, un índice HTML en `/catalogo` y un sitemap con las fichas conocidas. Las fichas `/titulo/ID` incluyen título y sinopsis desde el servidor. Si la app se sirvió en otro dominio, configura `OPENRTV_WEB_LEGACY_ORIGIN` para redirigir sus páginas y conservar sus rutas de API. Para la copia de Pages, configura también la variable de repositorio `OPENRTV_WEB_PUBLIC_ORIGIN`.

En Search Console, verifica la propiedad de prefijo de URL y envía su `/sitemap.xml` una vez que sea accesible desde Internet. Si el método elegido es la etiqueta HTML, configura en Coolify el valor de su atributo `content` como `OPENRTV_WEB_GOOGLE_VERIFICATION`. Consulta **Rendimiento** para seguir impresiones, clics y posición de las consultas de marca.

## MCP y descubrimiento de agentes

El despliegue público con catálogo CMS publica `/mcp` mediante Streamable HTTP. El SDK se compila con Bun dentro de `build/mcp-runtime.mjs` y Node lo carga al iniciar el servicio. Los clientes pueden llamar a `search` con una consulta y a `fetch` con el identificador de un título. Los resultados citan la ficha pública y el acceso es anónimo y de solo lectura.

El sitio publica la [guía de conexión](https://openrtv.cloud.hefesoft.com/agentes), `/llms.txt`, `/.well-known/ai-catalog.json` y `/mcp/server-card`. La guía se puede encontrar desde el portal de descargas y el sitemap.

**Conectar con…** lleva a la ficha oficial de instalación de cada conector publicado. Configura los enlaces con `OPENRTV_WEB_MCP_CLAUDE_LISTING`, `OPENRTV_WEB_MCP_CHATGPT_LISTING` y `OPENRTV_WEB_MCP_GEMINI_LISTING`. Sin enlace oficial, el proveedor aparece como pendiente de publicación. El catálogo es público y el conector usa acceso anónimo.

Para publicar, consulta los [materiales de registro y el borrador para ChatGPT](../integrations/mcp/README.md). Configura `OPENRTV_WEB_OPENAI_APPS_CHALLENGE` y `OPENRTV_WEB_GOOGLE_CONNECTED_APPS_TOKEN` con los valores que entregue cada consola para verificar el dominio de la VPS.

## Avisos de nuevo contenido

La campana de la PWA abre el interruptor de avisos de nuevos títulos y episodios. La suscripción es por navegador y se puede desactivar desde el mismo panel. En iPhone y iPad, se abre la PWA desde la pantalla de inicio para activar los avisos.

El servidor revisa cada 15 minutos el catálogo CMS. Detecta nuevos títulos en **Lo más reciente** y aumentos en el número de episodios anunciados por la fuente. La primera lectura establece la referencia inicial y las novedades de cada revisión se agrupan en un aviso.

En Coolify, monta un volumen privado en `/app/push-data`, con permisos de escritura para el usuario del contenedor, y configura `OPENRTV_WEB_PUSH_DIRECTORY=/app/push-data`. El volumen conserva las suscripciones, la cola de entrega y las claves Web Push a través de los reinicios. Usa una instancia del servicio y conserva el volumen al desplegar una actualización.
