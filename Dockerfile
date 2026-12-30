# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS web-build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html svelte.config.js tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM rust:1-bookworm AS server-build
WORKDIR /app/server

COPY server/Cargo.toml server/Cargo.lock ./
COPY server/data ./data
COPY server/src ./src
RUN cargo build --release --locked --bin sillage-server

FROM debian:bookworm-slim AS runtime
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl gosu tini tzdata \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 10001 sillage \
  && useradd --system --uid 10001 --gid sillage --home-dir /app --shell /usr/sbin/nologin sillage \
  && mkdir -p /data \
  && chown sillage:sillage /data

ENV SILLAGE_ENV=production \
  HOST=0.0.0.0 \
  PORT=3000 \
  DATA_DIR=/data \
  WEB_DIST=/app/dist \
  TZ=Europe/Paris

COPY --from=server-build /app/server/target/release/sillage-server /usr/local/bin/sillage-server
COPY --from=web-build /app/dist /app/dist
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["curl", "-fsS", "http://127.0.0.1:3000/api/health"]

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["/usr/local/bin/sillage-server"]
