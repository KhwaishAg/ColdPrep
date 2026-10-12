# ColdPrep images (SRS 3.8): web, API and worker are separate deployments built from one file.
#
#   docker build -f deploy/Dockerfile --target api    -t coldprep-api .
#   docker build -f deploy/Dockerfile --target worker -t coldprep-worker .
#   docker build -f deploy/Dockerfile --target web    -t coldprep-web \
#     --build-arg NEXT_PUBLIC_API_ORIGIN=/backend --build-arg API_INTERNAL_URL=http://api:4000 .
#   docker build -f deploy/Dockerfile --target migrate -t coldprep-migrate .
#
# `migrate` is a one-off: it applies the database migrations and exits. Run it before the new
# API and worker start (deploy/docker-compose.yml does).
#
# The web image carries the API's address inside it (the browser needs it, and the page's
# Content-Security-Policy names it), so it is built per environment.

ARG NODE_VERSION=24

# ---- dependencies and build ---------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS build
WORKDIR /app
RUN corepack enable
# The lockfile and manifests first, so a source change does not reinstall everything.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/ai/package.json packages/ai/
COPY packages/db/package.json packages/db/
COPY packages/ingestion/package.json packages/ingestion/
COPY packages/integrations/package.json packages/integrations/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY . .
# Where the API is, from the browser (an address, or a path like /backend in same-origin mode) and,
# in same-origin mode, from the web server (what /backend is forwarded to).
ARG NEXT_PUBLIC_API_ORIGIN=http://localhost:4000
ARG API_INTERNAL_URL=
ENV NEXT_PUBLIC_API_ORIGIN=${NEXT_PUBLIC_API_ORIGIN} \
    API_INTERNAL_URL=${API_INTERNAL_URL} \
    NEXT_TELEMETRY_DISABLED=1
# Generates the Prisma client, builds the packages, the API, the worker and the web app.
RUN pnpm db:generate && pnpm build

# ---- production dependencies only, then copied into a clean image so the build layers are not carried ----
FROM build AS prune
ENV CI=true
RUN pnpm install --frozen-lockfile --prod \
    && rm -rf /root/.cache /root/.local/share/pnpm/store

FROM node:${NODE_VERSION}-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=prune --chown=node:node /app /app
USER node

FROM runtime AS api
WORKDIR /app/apps/api
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]

FROM runtime AS worker
WORKDIR /app/apps/worker
ENV WORKER_METRICS_PORT=4001 WORKER_METRICS_HOST=0.0.0.0
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4001/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]

FROM runtime AS web
WORKDIR /app/apps/web
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["node_modules/.bin/next", "start", "--port", "3000"]

# The migration job needs the Prisma CLI, which is a development dependency, so it is built from
# the full image and not the pruned one.
FROM build AS migrate
ENV NODE_ENV=production
WORKDIR /app/packages/db
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]
