import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer, SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

const name = 'io.github.hefesoftsas/openrtv-colombia';
const title = 'Open RTV Colombia';
const version = '1.0.0';
const description = 'Busca y consulta fichas públicas en el catálogo de Open RTV Colombia.';
const repository = 'https://github.com/hefesoftsas/openrtv-colombia';
const cardType = 'application/mcp-server-card+json';
const requestLimit = 16 * 1024;
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const citation = { id: z.string(), title: z.string(), url: z.url() };
const fold = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const result = (value) => ({
  structuredContent: value,
  content: [{ type: 'text', text: JSON.stringify(value) }]
});
const unavailable = (text) => ({ isError: true, content: [{ type: 'text', text }] });

function rank(entry, phrase, terms) {
  const candidate = fold(entry.title);
  if (candidate === phrase) return 200;
  if (candidate.startsWith(phrase + ' ')) return 100;
  if (candidate.includes(phrase)) return 80;
  const summary = fold(entry.description);
  if (summary.includes(phrase)) return 60;
  const candidateWords = new Set(candidate.split(' '));
  const summaryWords = new Set(summary.split(' '));
  return terms.reduce((score, term) => score + (candidateWords.has(term) ? 8 : summaryWords.has(term) ? 2 : 0), 0);
}

export function createMcpService(origin, catalog) {
  const websiteUrl = origin + '/';
  const info = { name, title, version, description, websiteUrl };
  const host = new URL(origin).host;
  const endpoint = origin + '/mcp';
  const cardUrl = endpoint + '/server-card';
  const catalogUrl = origin + '/catalogo';
  const reference = (entry) => ({ id: entry.id, title: entry.title, url: origin + '/titulo/' + entry.id });
  let inFlight = 0;

  const handler = createMcpHandler(() => {
    const server = new McpServer(info, {
      instructions: 'Usa search para encontrar títulos y fetch para consultar su sinopsis. Cita siempre la URL canónica de la ficha.'
    });
    server.registerTool('search', {
      title: 'Buscar en el catálogo público',
      description: 'Busca por título o palabras clave de la sinopsis. Devuelve hasta 12 resultados con URLs para citar.',
      annotations,
      inputSchema: { query: z.string().trim().min(1).max(120) },
      outputSchema: { results: z.array(z.object(citation)) }
    }, async ({ query }) => {
      const phrase = fold(query);
      if (!phrase) return result({ results: [] });
      const snapshot = await catalog.refresh();
      if (!snapshot) return unavailable('El catálogo no está disponible temporalmente.');
      const terms = [...new Set(phrase.split(' ').filter((word) => word.length >= 3))];
      const results = [...snapshot.items.values()]
        .map((entry) => ({ entry, score: rank(entry, phrase, terms) }))
        .filter(({ score }) => score > 0)
        .sort((first, second) => second.score - first.score || first.entry.title.localeCompare(second.entry.title, 'es-CO'))
        .slice(0, 12)
        .map(({ entry }) => reference(entry));
      return result({ results });
    });
    server.registerTool('fetch', {
      title: 'Consultar la ficha de un título',
      description: 'Devuelve la sinopsis pública y la URL canónica del título identificado por search.',
      annotations,
      inputSchema: { id: z.string().regex(/^[1-9]\d{0,8}$/) },
      outputSchema: { ...citation, text: z.string() }
    }, async ({ id }) => {
      const snapshot = await catalog.refresh();
      if (!snapshot) return unavailable('El catálogo no está disponible temporalmente.');
      const listed = snapshot.items.get(id);
      if (!listed) return unavailable('El título no está en el catálogo público.');
      const entry = await catalog.title(id).catch(() => null) || listed;
      return result({ ...reference(entry), text: entry.description || listed.description || entry.title });
    });
    return server;
  }, { maxRequestBodySize: requestLimit, maxSubscriptions: 0 });
  const serve = toNodeHandler(handler, { maxRequestBodySize: requestLimit });

  const documents = new Map([
    ['/llms.txt', {
      type: 'text/plain',
      body: [
        '# Open RTV Colombia',
        '',
        '> Reproductor de código abierto con un catálogo público de películas, series, documentales y pódcast.',
        '',
        '## Catálogo público',
        '',
        `- [Inicio](${websiteUrl}): información sobre la aplicación y títulos destacados.`,
        `- [Catálogo de títulos](${catalogUrl}): índice HTML con enlaces canónicos y fichas de títulos.`,
        `- [Sitemap](${origin}/sitemap.xml): URLs públicas rastreables.`,
        '',
        '## Model Context Protocol',
        '',
        `- [Servidor MCP](${endpoint}): Streamable HTTP de solo lectura, sin inicio de sesión. Usa search con query y fetch con el id devuelto por search.`,
        `- [Guía de conexión](${origin}/agentes): esquema de uso para clientes MCP.`,
        `- [Catálogo de IA](${origin}/.well-known/ai-catalog.json): descubrimiento automático del servidor.`,
        `- [Ficha del servidor MCP](${cardUrl}): metadatos del servidor y dirección de conexión.`,
        ''
      ].join('\n')
    }],
    ['/.well-known/ai-catalog.json', {
      type: 'application/ai-catalog+json',
      body: JSON.stringify({
        specVersion: '1.0',
        entries: [{ identifier: `urn:air:${new URL(origin).hostname}:mcp:openrtv-colombia`, type: cardType, url: cardUrl }]
      })
    }],
    ['/mcp/server-card', {
      type: cardType,
      body: JSON.stringify({
        $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
        ...info,
        repository: { url: repository, source: 'github' },
        remotes: [{ type: 'streamable-http', url: endpoint,
          supportedProtocolVersions: ['2026-07-28', ...SUPPORTED_PROTOCOL_VERSIONS.filter((revision) => revision >= '2025-03-26')] }]
      })
    }]
  ]);

  return {
    endpoint,
    documents,
    async handle(req, res) {
      const authority = req.headers.host || req.headers[':authority'];
      const requestOrigin = req.headers.origin;
      const status = authority !== host ? 421 : requestOrigin && requestOrigin !== origin ? 403 : inFlight >= 24 ? 429 : 0;
      if (status) {
        res.writeHead(status);
        res.end();
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      inFlight++;
      try {
        return await serve(req, res);
      } finally {
        inFlight--;
      }
    }
  };
}
