# All-in-One Dockerfile optimized for Altare (altare.gg) & single-container PaaS
# Stage 1: Build Frontend
FROM node:20-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

# Stage 2: Build Backend
FROM node:20-alpine AS backend-builder
WORKDIR /app/backend
RUN apk add --no-cache python3 make g++
COPY backend/package*.json ./
RUN npm install
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build

# Stage 3: Unified Production Runtime (with ffmpeg & yt-dlp for MusicBots)
FROM node:20-alpine AS runner
WORKDIR /app
RUN apk add --no-cache libstdc++ wget tzdata ffmpeg python3 \
    && wget -qO /usr/local/bin/yt-dlp https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp \
    && chmod +x /usr/local/bin/yt-dlp

ENV NODE_ENV=production
ENV PORT=3000
ENV DB_PATH=/app/data/teamanager.db
ENV TZ=Asia/Tehran

COPY backend/package*.json ./
RUN apk add --no-cache --virtual .build-deps make g++ \
    && npm install --omit=dev \
    && apk del .build-deps

COPY --from=backend-builder /app/backend/dist ./dist
COPY --from=frontend-builder /app/frontend/dist ./public

RUN mkdir -p /app/data/audio
VOLUME ["/app/data"]

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://localhost:${PORT}/api/health || exit 1

CMD ["node", "dist/index.js"]
