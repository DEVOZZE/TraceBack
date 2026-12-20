# syntax=docker/dockerfile:1

# ---- Build: install everything, compile TypeScript and the dashboard -------
FROM node:22-bookworm-slim AS build
WORKDIR /app
# Toolchain in case better-sqlite3 has no prebuilt binary for this platform.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/dashboard/package.json apps/dashboard/
COPY examples/demo-api/package.json examples/demo-api/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

# ---- Runtime: only the built output and production dependencies -----------
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    TRACEBACK_HOST=0.0.0.0 \
    TRACEBACK_PORT=4319 \
    TRACEBACK_DB=/data/traceback.db
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/shared/package.json packages/shared/
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/packages/core/package.json packages/core/
COPY --from=build /app/packages/core/dist packages/core/dist
COPY --from=build /app/packages/core/drizzle packages/core/drizzle
COPY --from=build /app/apps/server/package.json apps/server/
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/dashboard/dist apps/dashboard/dist
COPY --from=build /app/examples/demo-api/package.json examples/demo-api/
COPY --from=build /app/examples/demo-api/dist examples/demo-api/dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 4319
CMD ["node", "apps/server/dist/cli.js", "serve"]
