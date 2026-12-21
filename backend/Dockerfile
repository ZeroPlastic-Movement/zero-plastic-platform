# Portable container image for the ZeroPlastic API.
# Runs the same way on Azure App Service, Google Cloud Run, AWS App Runner/ECS, or any VM with Docker.

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
ENV PORT=8080
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
# Certificate template image (read at runtime).
COPY assets ./assets
COPY package.json ./
USER node
EXPOSE 8080
# Apply pending database migrations, then start the API.
# The student_verification migration failed part-way on its first live run (21 Dec 2026); marking it
# rolled back lets the fixed, re-runnable version apply. Harmless (and ignored) once it has applied.
CMD ["sh", "-c", "npx prisma migrate resolve --rolled-back 20261221070000_student_verification >/dev/null 2>&1; npx prisma migrate deploy && node dist/server.js"]
