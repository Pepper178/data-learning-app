# Caddy 2.11.9, rebuilt with xcaddy so its Go dependencies carry security fixes that
# are newer than the official binary (see `--replace` below), plus Alpine updates.
FROM caddy:2.11.9-builder-alpine AS builder
RUN xcaddy build v2.11.9 \
    --replace golang.org/x/net=golang.org/x/net@v0.62.0 \
    --output /tmp/caddy-built \
    # A plain copy drops file capabilities: we listen on 8080 and run with no
    # capabilities and no-new-privileges, where a binary with file caps cannot start.
    && cat /tmp/caddy-built > /caddy && chmod 0755 /caddy

FROM caddy:2.11.9-alpine
RUN apk upgrade --no-cache
COPY --from=builder /caddy /usr/bin/caddy
# Non-root; listens on 8080. Caddy's data and config dirs go to the tmpfs at /tmp
# (no certificates are stored: TLS ends at Cloudflare).
ENV XDG_DATA_HOME=/tmp/data XDG_CONFIG_HOME=/tmp/config
USER 1000:1000
