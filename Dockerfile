# Build the application bundle with the project lockfile for reproducibility.
FROM node:26.13.1-alpine3.23 AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# Install only runtime dependencies in a separate stage.
FROM node:26.13.1-alpine3.23 AS production-deps

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Production image: only runtime dependencies and the bundled app.
FROM node:26.13.1-alpine3.23 AS production

# The API only needs Node at runtime. Update Alpine packages and remove npm,
# which is only needed in the build stages and brings an extra CLI attack surface.
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
             /usr/local/bin/pnpm /usr/local/bin/pnpx /usr/local/bin/yarn \
             /usr/local/bin/yarnpkg

ENV NODE_ENV=production \
    PORT=3000
 
WORKDIR /app

COPY --from=production-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./package.json

USER node

EXPOSE 3000

# The app's /health endpoint checks the Express process. Startup also requires
# PostgreSQL and Redis; those dependencies are checked during app startup.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health', (r) => { r.resume(); process.exit(r.statusCode === 200 ? 0 : 1) }).on('error', () => process.exit(1))"

CMD ["node", "dist/server.js"]
