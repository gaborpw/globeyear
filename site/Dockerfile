# The site's image for Railway (docs/deploy.md). Railway builds with a Dockerfile it finds at the root of the
# service's source directory (docs.railway.com/builds/dockerfiles), here site/, the service's root directory. A
# Dockerfile, not railway.json, because Railway's Config as Code is deprecated, new services cannot opt into it, and
# existing files stop being read on 2027-01-01 (docs.railway.com/config-as-code). The settings that only live on the
# service (pre-deploy command, health check, watch paths, restart policy) are listed in docs/deploy.md.
#
# It serves the build with `next start`, the server the browser tests run against, not `output: "standalone"`:
# Next.js documents `next start` as supporting every feature, the pre-deploy command needs Drizzle's migrator and the
# drizzle/ folder, which standalone tracing leaves out, and the map files in data/ are read at run time from the
# working directory, which tracing cannot see. The cost is a larger image (every production dependency).
#
# Build arguments (Railway passes a service variable to the build only when an ARG names it,
# docs.railway.com/guides/build-time-vs-runtime-secrets):
#   DATA_RELEASE, DATA_SHA256  the data release whose map files the site serves, and the archive's SHA-256.
#   DATA_RELEASE_TOKEN         a GitHub token that can read the repository's contents, while the repository is private.
# All three are used in the `data` stage only. That stage's layers and history are not part of the final image, so the
# token is not in what runs. Nothing else of the build reads a secret; DATABASE_URL, PLAYER_COOKIE_SECRET and
# DAILY_EPOCH are read when the server starts, never at build time.
#
# Install scripts never run (npm ci --ignore-scripts), as in CI. The image runs as the `node` user, not root.

# Node 24 (site/.nvmrc), Debian bookworm, pinned by digest so a rebuild uses the same base. Update the digest on purpose.
FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS base
# No telemetry from the build or the server (nextjs.org/telemetry), and no npm update check in the pre-deploy command.
ENV NEXT_TELEMETRY_DISABLED=1 NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /app

# Every dependency, for the data step and the build.
FROM base AS deps
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts

# The map files, downloaded from the pinned data release and checked against its SHA-256 (scripts/sync-data.ts).
# dist/ is not in the repository, so a build without DATA_RELEASE stops here and says why.
FROM base AS data
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY scripts/sync-data.ts ./scripts/
COPY src/server/catalogue-schema.ts ./src/server/
ARG DATA_RELEASE
ARG DATA_SHA256
ARG DATA_RELEASE_TOKEN
RUN if [ -z "$DATA_RELEASE" ] || [ -z "$DATA_SHA256" ]; then \
      echo "DATA_RELEASE and DATA_SHA256 must be set on the service: the image takes its map files from that data release (docs/deploy.md)" >&2; \
      exit 1; \
    fi \
 && node scripts/sync-data.ts

# The production build. `next build` itself, not `npm run build`: its prebuild step (`npm run data`) already ran above.
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
COPY --from=data /app/data ./data
RUN node_modules/.bin/next build

# Production dependencies only, for the image that runs.
FROM base AS prod-deps
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --ignore-scripts

FROM base AS run
ENV NODE_ENV=production
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json next.config.ts tsconfig.json ./
# next.config.ts imports the security headers; `next start` loads the config again when it starts.
COPY src/server/security-headers.ts ./src/server/
COPY --from=build /app/.next ./.next
COPY --from=data /app/data ./data
# The pre-deploy command, `npm run db:migrate`, runs in this image (docs.railway.com/deployments/pre-deploy-command).
COPY drizzle ./drizzle
COPY scripts/migrate.ts ./scripts/
# The files above stay owned by root, so the server cannot change them; it may write only Next.js's own cache.
RUN rm -rf .next/cache && mkdir .next/cache && chown node:node .next/cache
USER node
# Railway sets PORT, and `next start` listens on it (its -p option reads PORT). Every address, so Railway's edge and
# its health check reach it. Node runs as process 1 and Next.js handles SIGTERM itself, so a redeploy stops it cleanly.
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0"]
