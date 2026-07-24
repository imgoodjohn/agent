# Stage 1: build both backend and frontend
FROM node:18-alpine AS builder

WORKDIR /app

# Install native build tools, OpenSSL and ca-certificates
RUN apk add --no-cache openssl ca-certificates python3 make g++

# Copy backend and frontend package manifests
COPY package*.json ./
COPY frontend/package*.json ./frontend/

# Install dependencies (backend + frontend)
# npm install is used because the repo does not commit package-lock.json
RUN npm install && \
    cd frontend && npm install

# Copy source code
COPY . .

# Generate Prisma client and build backend + frontend
RUN npx prisma generate && \
    npm run build && \
    cd frontend && npm run build

# Stage 2: production runtime
FROM node:18-alpine

WORKDIR /app

# Prisma engine and axios need OpenSSL + CA certificates at runtime
RUN apk add --no-cache openssl ca-certificates

# Copy backend artifacts
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/frontend/dist ./frontend/dist

# Create uploads/logs directories
RUN mkdir -p uploads logs

ENV NODE_ENV=production

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/health', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

COPY scripts/docker-entrypoint.sh /app/scripts/docker-entrypoint.sh
RUN chmod +x /app/scripts/docker-entrypoint.sh

ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]
CMD []
