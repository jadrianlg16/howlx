# HOWLX Next.js front end.
#
# node:20-slim, not alpine: Prisma 5.14 needs glibc + OpenSSL, and the house
# alpine recipe costs an afternoon of musl query-engine debugging here.
FROM node:20-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# --- deps --------------------------------------------------------------------
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
# `postinstall` runs `prisma generate`, which needs prisma/ present above.
RUN npm ci

# --- build -------------------------------------------------------------------
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# next.config.js rewrites are evaluated by `next build` and frozen into
# routes-manifest.json, so this has to be a build-time value — setting
# HOWLX_API_URL only at runtime silently leaves the proxy pointed at localhost.
ARG HOWLX_API_URL=http://api:8000

# The build only needs the env schema to *parse*; real secrets are supplied at
# runtime. DATABASE_URL must still be a syntactically valid URL for env.js.
ENV SKIP_ENV_VALIDATION=1 \
    NEXT_TELEMETRY_DISABLED=1 \
    HOWLX_API_URL=$HOWLX_API_URL \
    DATABASE_URL=postgresql://placeholder:placeholder@localhost:5432/placeholder

RUN npx prisma generate && npm run build

# --- runtime -----------------------------------------------------------------
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs

# `output: "standalone"` in next.config.js emits a self-contained server bundle
# plus only the node_modules it actually needs.
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
