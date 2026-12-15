# ---- build stage ----
FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
# Seed only what carries no resident data (DOCX templates). The master xlsx
# and logbooks are restricted, so they are NOT baked in — the operator copies
# the master Excel into data/ and imports it manually on first run.
RUN mkdir -p data-seed/templates && cp -r data/templates/. data-seed/templates/

# ---- run stage ----
FROM node:22-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production PORT=8000 HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/data-seed ./data-seed
EXPOSE 8000
CMD ["node", "server.js"]