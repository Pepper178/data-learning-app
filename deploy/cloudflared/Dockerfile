# cloudflared on a minimal base. The official image is distroless/base, which carries
# OpenSSL; cloudflared is a static Go binary and never uses it. distroless/static has
# only CA certificates and tzdata, so image scans stay meaningful.
FROM cloudflare/cloudflared:2026.12.2 AS upstream

# Pinned by digest (the tag moves). Keep the tag: without it Dependabot follows latest, which runs as root.
FROM gcr.io/distroless/static-debian13:nonroot@sha256:8ce6dd87e9823c5b48dcfb2c8604714ccb351ce59607327bcc4957448da279b5
COPY --from=upstream /usr/local/bin/cloudflared /usr/local/bin/cloudflared
ENV NO_AUTOUPDATE=true
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/cloudflared", "--no-autoupdate"]
