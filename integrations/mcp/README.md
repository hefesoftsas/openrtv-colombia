# Publicación del conector Open RTV Colombia

El endpoint es [https://openrtv.cloud.hefesoft.com/mcp](https://openrtv.cloud.hefesoft.com/mcp). Usa Streamable HTTP y acceso anónimo. `search` localiza títulos del catálogo público y `fetch` devuelve la sinopsis y el enlace canónico. Ambas herramientas son de solo lectura.

## Registro público de MCP

La ficha [server.json](server.json) describe el servidor remoto en el registro público de MCP. El workflow **Publicar en el registro MCP** se ejecuta manualmente desde `main` y autentica el repositorio de Hefesoft mediante OIDC. Su publicación es independiente de las fichas de instalación en Claude, ChatGPT y Gemini.

## Datos de la ficha

- Nombre comercial: Open RTV Colombia.
- Publicador: hefesoftlabs.
- Descripción: Busca películas, series, documentales y pódcast del catálogo público de Open RTV Colombia y consulta sus sinopsis.
- Capacidades: buscar por nombre, descubrir títulos por palabras de la sinopsis y consultar la ficha pública de un título.
- Documentación: [guía del servidor](https://openrtv.cloud.hefesoft.com/agentes).
- Icono: [Open RTV Colombia, PNG de 512 × 512](https://openrtv.cloud.hefesoft.com/icons/openrtv-512.png).
- [Privacidad](https://openrtv.cloud.hefesoft.com/agentes/privacidad), [términos](https://openrtv.cloud.hefesoft.com/agentes/terminos) y [soporte](https://github.com/hefesoftsas/openrtv-colombia/issues).

Consultas de ejemplo para Gemini y Claude:

- «Open RTV Colombia, busca La estrategia del caracol y muéstrame su ficha».
- «Open RTV Colombia, encuentra películas que traten sobre música y dame sus enlaces».
- «¿De qué trata Los Puros Criollos según el catálogo de Open RTV Colombia?».

## Registros y activación en el botón

| Plataforma | Consola de publicación | Enlace que consume la web |
|---|---|---|
| Claude | [Directorio de Claude](https://claude.ai/directory/manage) | La ficha emitida por el directorio en `OPENRTV_WEB_MCP_CLAUDE_LISTING` |
| ChatGPT | [OpenAI Platform](https://platform.openai.com/plugins) | La ficha publicada en `OPENRTV_WEB_MCP_CHATGPT_LISTING` |
| Gemini | [Google Connected Console](https://connected.google.com/console) | El enlace oficial de conexión emitido por Google en `OPENRTV_WEB_MCP_GEMINI_LISTING` |

El borrador de ChatGPT está en `chatgpt/`. Genera el ZIP con `(cd integrations/mcp/chatgpt && zip -r /tmp/openrtv-colombia-chatgpt.zip plugin.json mcp.json assets)`. Los casos de revisión están incluidos. Falta la grabación demostrativa en ChatGPT y la revisión del proveedor.

Configura `OPENRTV_WEB_OPENAI_APPS_CHALLENGE` con el token de la consola para `/.well-known/openai-apps-challenge`. Configura `OPENRTV_WEB_GOOGLE_CONNECTED_APPS_TOKEN` con el valor de `verification_tokens` para que la VPS sirva `/.well-known/google-connected-apps`. Los valores se administran en el entorno del despliegue.

Publica cada conector desde su consola y comprueba desde una cuenta elegible que su ficha permite instalarlo y llamar a `search` y `fetch`. Agrega a la web solamente los enlaces de instalación emitidos por los proveedores.
