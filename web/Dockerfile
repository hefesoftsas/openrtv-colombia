FROM oven/bun:1.5.0 AS build
WORKDIR /src/web
COPY web/package.json web/bun.lock ./
RUN bun install --frozen-lockfile
COPY web/*.js web/*.mjs web/*.css web/manifest.webmanifest ./
COPY web/icons/ ./icons/
COPY core/src/main/assets/www/api.js core/src/main/assets/www/watch-party.js /src/core/src/main/assets/www/
COPY core/src/main/assets/www/assets/openrtv-icon.svg /src/core/src/main/assets/www/assets/openrtv-icon.svg
COPY mobile/src/main/assets/www/app.js mobile/src/main/assets/www/index.html mobile/src/main/assets/www/styles.css /src/mobile/src/main/assets/www/
RUN bun run build

FROM node:22-bookworm-slim AS runtime
ARG REVISION
LABEL org.opencontainers.image.source="https://github.com/hefesoftsas/openrtv-colombia" \
      org.opencontainers.image.revision="${REVISION}"
WORKDIR /app
ENV NODE_ENV=production OPENRTV_WEB_HOST=0.0.0.0 PORT=4173 OPENRTV_WEB_REVISION=${REVISION}
RUN apt-get update && apt-get install -y --no-install-recommends webp \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -m 0700 -o node -g node /app/push-data
COPY --from=build --chown=node:node /src/web/build ./build
COPY --from=build --chown=node:node /src/web/*.mjs ./
USER node
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD ["node", "-e", "fetch('http://127.0.0.1:4173/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.mjs"]
