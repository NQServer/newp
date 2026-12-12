FROM node:20-alpine AS builder

WORKDIR /app
RUN apk add --no-cache python3 make g++

COPY package*.json ./
RUN npm install

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:20-alpine AS runner

WORKDIR /app
RUN apk add --no-cache libstdc++ wget tzdata ffmpeg python3 \
    && wget -qO /usr/local/bin/yt-dlp https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp \
    && chmod +x /usr/local/bin/yt-dlp

ENV NODE_ENV=production
COPY package*.json ./
RUN apk add --no-cache --virtual .build-deps make g++ \
    && npm install --omit=dev \
    && apk del .build-deps

COPY --from=builder /app/dist ./dist
RUN mkdir -p /app/data/audio

EXPOSE 3000
CMD ["node", "dist/index.js"]
