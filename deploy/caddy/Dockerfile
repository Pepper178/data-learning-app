# The only HTTP entry point: Caddy with the built web app and the Caddyfile inside.
# Build context: the repository root (see /.dockerignore):
#   docker build -f deploy/caddy/Dockerfile .

# 1. The web app (static files in /web/dist).
FROM node:26.14.0-alpine AS web
RUN npm install -g pnpm@12.26.0
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY web/package.json web/
RUN pnpm install --frozen-lockfile --filter web
COPY content content
COPY web web
# Identity provider to skip Keycloak's login page for (empty: show it, for the auth e2e test).
ARG VITE_SIGNIN_IDP=github
ENV VITE_SIGNIN_IDP=$VITE_SIGNIN_IDP
RUN pnpm --filter web build

# 2. Caddy 2.11.9, rebuilt with xcaddy so its Go dependencies carry security fixes that
# are newer than the official binary (see `--replace` below).
FROM caddy:2.11.9-builder-alpine AS builder
RUN xcaddy build v2.11.9 \
    --replace golang.org/x/net=golang.org/x/net@v0.62.0 \
    --replace github.com/klauspost/compress=github.com/klauspost/compress@v1.20.5 \
    --output /tmp/caddy-built \
    # A plain copy drops file capabilities: we listen on 8080 and run with no
    # capabilities and no-new-privileges, where a binary with file caps cannot start.
    && cat /tmp/caddy-built > /caddy && chmod 0755 /caddy

# 3. Runtime: Alpine updates, our binary, config and site.
FROM caddy:2.11.9-alpine
RUN apk upgrade --no-cache
COPY --from=builder /caddy /usr/bin/caddy
COPY deploy/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=web /src/web/dist /srv/web
LABEL org.opencontainers.image.source=https://github.com/Pepper178/data-learning-app
# Non-root; listens on 8080. Caddy's data and config dirs go to the tmpfs at /tmp
# (no certificates are stored: TLS ends at Cloudflare).
ENV XDG_DATA_HOME=/tmp/data XDG_CONFIG_HOME=/tmp/config
USER 1000:1000
