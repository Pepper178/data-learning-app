# Keycloak, optimized build (https://www.keycloak.org/server/containers).
# Build-time options: Postgres, health endpoints, served under /auth.
FROM quay.io/keycloak/keycloak:26.8.4-2 AS builder
ENV KC_DB=postgres \
    KC_HEALTH_ENABLED=true \
    KC_HTTP_RELATIVE_PATH=/auth \
    KC_CACHE=local
RUN /opt/keycloak/bin/kc.sh build

FROM quay.io/keycloak/keycloak:26.8.4-2
COPY --from=builder /opt/keycloak/ /opt/keycloak/
# Imported on first start only (skipped once the realm exists).
COPY realm-learn.json /opt/keycloak/data/import/learn-realm.json
# Login pages in the app's look (realm setting loginTheme=learn, apply-realm.sh).
COPY themes/learn /opt/keycloak/themes/learn
USER 1000
ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]
CMD ["start", "--optimized", "--import-realm"]
