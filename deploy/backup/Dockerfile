# Nightly encrypted backups: pg_dump (Postgres 17 client), age, rclone (to R2), curl.
FROM alpine:3.25.0
RUN apk upgrade --no-cache \
 && apk add --no-cache postgresql17-client age rclone curl tzdata \
 && adduser -D -H -u 1000 backup \
 # Mount points owned by the backup user, so new volumes start out writable for it.
 && mkdir -p /metrics /backups && chown backup:backup /metrics /backups
COPY backup.sh schedule.sh restore-inside.sh /usr/local/bin/
COPY age-recipients.txt /etc/backup/age-recipients.txt
LABEL org.opencontainers.image.source=https://github.com/Pepper178/data-learning-app
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/schedule.sh"]
