# cloudflared on a minimal base. The official image is distroless/base, which carries
# OpenSSL; cloudflared is a static Go binary and never uses it. distroless/static has
# only CA certificates and tzdata, so image scans stay meaningful.
FROM cloudflare/cloudflared:2026.12.0 AS upstream

# distroless static-debian13:nonroot, pinned by digest (the tag moves).
FROM gcr.io/distroless/static-debian13@sha256:4c2cd1dee442c9a99924a378c7c126fac8fef14771579ef567c3f2bdd7a5122a
COPY --from=upstream /usr/local/bin/cloudflared /usr/local/bin/cloudflared
ENV NO_AUTOUPDATE=true
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/cloudflared", "--no-autoupdate"]
