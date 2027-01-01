# RTVCPlay Web

Desde la raíz del repositorio, con Bun 1.5 o posterior y Node.js 22 o posterior:

```sh
cd web
bun install --frozen-lockfile
bun run build
bun run start
```

Abre http://127.0.0.1:4173. Bun genera la compilación en `web/build/` con JavaScript y CSS minificados y variantes Brotli y gzip. Node sirve esa compilación por HTTP/2 cuando hay TLS. Repite `bun run build` después de editar los archivos web. El servidor reutiliza el catálogo y las fichas de la aplicación móvil. El reproductor usa HLS nativo si está disponible y HLS.js en otros navegadores compatibles.

Para habilitar comentarios, reacciones y rankings, copia `web/.env.example` a `web/.env` y configura `RTVC_SUPABASE_URL` y `RTVC_SUPABASE_PUBLISHABLE_KEY` (consulta la [guía completa de Supabase](../supabase/README.md)). La clave publicable se entrega al navegador. El servidor no necesita una clave secreta ni la contraseña de la base de datos.

Para servirlo en otro equipo, configura `RTVC_WEB_HOST` y `PORT` y termina TLS en el proxy de tu entorno o configura `RTVC_WEB_TLS_CERT` y `RTVC_WEB_TLS_KEY` con las rutas del certificado y la clave del servidor. Las reacciones de la comunidad y la publicación requieren HTTPS o una dirección de bucle local, además de almacenamiento local habilitado. Mi Lista y el progreso se guardan en el navegador. El voto comunitario del navegador y el del televisor usan identificadores independientes.

ALTCHA valida cada comentario y respuesta en Supabase. Aplica las migraciones de ALTCHA y actualiza las aplicaciones Android antes de usar versiones antiguas para publicar. El widget usa desafíos de un solo uso y no requiere claves de otro proveedor.

## Red interna en macOS

Para este despliegue, `local.rtvcplay.web` inicia Node al entrar en la sesión de macOS. El servicio usa la copia de ejecución en `~/Library/Application Support/RTVCPlay` y lee `web/.env.lan` desde ese directorio. Para actualizar, copia la nueva compilación `web/build/` y `web/server.mjs` a ese directorio y reinicia el servicio. El proceso se enlaza a la interfaz de la red local. La dirección y el nombre `.local` deben coincidir con los nombres del certificado. Si cambia la dirección IP del equipo, actualiza la configuración y emite un certificado para la nueva dirección.

Instala `web/.lan/rtvcplay-ca.cer` como autoridad de confianza en los dispositivos autorizados de la red antes de abrir el enlace HTTPS. Conserva las claves privadas en la máquina que aloja la aplicación. Los comentarios y reacciones usan Supabase y el catálogo y la reproducción usan los servicios de RTVC, por lo que los dispositivos necesitan conexión a Internet.

## Controles por pantalla

La navegación usa una barra inferior en teléfono y un menú lateral desde 768 px. En el reproductor puedes volver o avanzar 10 segundos, pausar, cambiar de capítulo y entrar a pantalla completa. En teléfono también puedes saltar con un doble toque en los bordes del video. **Más controles** reúne las acciones secundarias. Los subtítulos aparecen cuando el video ofrece una pista.

Los comentarios se abren en una hoja desplazable en pantallas angostas o bajas y en un panel lateral cuando hay espacio. Cambiar el tamaño de la ventana con el panel abierto conserva el video y su posición. Con teclado puedes usar Tab y las flechas para mover el foco, Enter para activar un control y Escape para cerrar los comentarios o la ficha. Un mando puede usar las flechas cuando el navegador las entrega como eventos de teclado.

Al terminar un capítulo, el reproductor ofrece el siguiente con una cuenta regresiva que puedes cancelar. La búsqueda por voz, la ventana flotante y el envío a un televisor aparecen cuando el navegador ofrece esas capacidades. Las descargas para ver sin conexión se gestionan en la app nativa.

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

Abre la web por HTTPS con el certificado de la red local ya confiable. Usa **Instalar RTVCPlay** cuando el navegador lo ofrezca. En iPhone o iPad, abre la página en Safari y usa **Compartir → Añadir a pantalla de inicio**.

Después de la primera visita, la PWA guarda la interfaz, el catálogo reciente y una selección de portadas consultadas. Mi Lista sigue disponible sin conexión. La reproducción, la búsqueda en el catálogo remoto y la comunidad necesitan conexión.

## SEO y fichas públicas

El despliegue interno y la app de escritorio indican a los buscadores que no indexen sus páginas. En un despliegue público propio, configura `RTVC_WEB_PUBLIC_ORIGIN` con el origen HTTPS del dominio autorizado. Ese modo activa URLs canónicas, robots.txt y un sitemap con las fichas conocidas del catálogo. Las fichas `/titulo/ID` incluyen título y sinopsis en el HTML que recibe el buscador.

En Search Console, verifica ese dominio y envía su `/sitemap.xml` una vez que sea accesible desde Internet. Un resultado de Lighthouse mide la calidad técnica de una visita y no garantiza una posición en Google.
