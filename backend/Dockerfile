# Shared by every stage: Node, OpenSSL for Prisma, and pg_dump for backups.
FROM node:22-slim AS base
COPY docker/install-pg-client.sh /tmp/install-pg-client.sh
RUN sh /tmp/install-pg-client.sh && rm /tmp/install-pg-client.sh
WORKDIR /app

# Everything installed and the Prisma client generated. The integration tests
# run in this stage (see docker-compose.test.yml).
FROM base AS test
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run generate

# Build
FROM test AS build
RUN npm run build
# Leave only what production needs. The generated Prisma client stays.
RUN npm prune --omit=dev

# Runtime
FROM base AS runtime
ENV NODE_ENV=production ENVIRONMENT=production PORT=8080 BACKUP_DIR=/backups \
    NODE_OPTIONS=--disable-warning=ExperimentalWarning \
    NPM_CONFIG_UPDATE_NOTIFIER=false
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/package-lock.json ./
EXPOSE 8080
# Checked every 2 seconds while starting, so a deploy is reported healthy as
# soon as the server answers, then every 30 seconds.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthcheck').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Apply any new migrations, then start. This is `npm run start` with one
# difference: `exec` makes Node the container's main process, so it receives
# Docker's stop signal itself and shuts down cleanly.
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && exec node --enable-source-maps dist/src/services/api-service.js"]
