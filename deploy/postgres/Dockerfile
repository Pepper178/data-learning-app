# Postgres 17 for this stack: the official image with Alpine security updates applied
# and gosu removed. gosu is only used when the entrypoint starts as root; this
# container always runs as the postgres user (compose: user: postgres).
FROM postgres:17.12-alpine

USER root
RUN apk upgrade --no-cache \
 && rm -f /usr/local/bin/gosu
USER postgres
