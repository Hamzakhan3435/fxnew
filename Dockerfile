# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/package.json
COPY server/package.json server/package.json
COPY client/package.json client/package.json
RUN npm ci
COPY tsconfig.base.json ./
COPY shared shared
COPY server server
COPY client client
# VITE_* values are baked in at build time; pass public values only.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
ARG VITE_ADS_ENABLED=false
ARG VITE_ADSENSE_CLIENT_ID
ARG VITE_ADSENSE_SLOT_HEADER
ARG VITE_ADSENSE_SLOT_SIDEBAR
ARG VITE_ADSENSE_SLOT_INFEED
ARG VITE_ADSENSE_SLOT_MOBILE
ARG VITE_PLAUSIBLE_DOMAIN
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY \
    VITE_ADS_ENABLED=$VITE_ADS_ENABLED \
    VITE_ADSENSE_CLIENT_ID=$VITE_ADSENSE_CLIENT_ID \
    VITE_ADSENSE_SLOT_HEADER=$VITE_ADSENSE_SLOT_HEADER \
    VITE_ADSENSE_SLOT_SIDEBAR=$VITE_ADSENSE_SLOT_SIDEBAR \
    VITE_ADSENSE_SLOT_INFEED=$VITE_ADSENSE_SLOT_INFEED \
    VITE_ADSENSE_SLOT_MOBILE=$VITE_ADSENSE_SLOT_MOBILE \
    VITE_PLAUSIBLE_DOMAIN=$VITE_PLAUSIBLE_DOMAIN
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production CLIENT_DIST_PATH=./client/dist
RUN apk add --no-cache wget
COPY package.json package-lock.json ./
COPY shared/package.json shared/package.json
COPY server/package.json server/package.json
COPY client/package.json client/package.json
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/shared/dist shared/dist
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/client/dist client/dist
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-4000}/api/v1/health" || exit 1
# Migrations run via Supabase CLI (supabase db push) before deploy, not in the container.
CMD ["node", "server/dist/index.js"]
