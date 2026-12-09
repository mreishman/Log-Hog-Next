FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

FROM node:22-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# Tiny separate install so the migration step has `pg` regardless of what Next traced.
FROM node:22-alpine AS migrate
WORKDIR /migrate
RUN printf '{"type":"module","dependencies":{"pg":"^8.13.0"}}' > package.json && npm install --omit=dev
COPY scripts/migrate.ts ./migrate.ts
COPY drizzle ./drizzle

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=1337 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=migrate /migrate /migrate
EXPOSE 1337
# Apply SQL migrations, then start the server.
CMD ["sh", "-c", "cd /migrate && node migrate.ts && cd /app && node server.js"]
