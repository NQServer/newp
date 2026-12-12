import express from 'express';
import cors from 'cors';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import { config } from './config';
import { initDatabase } from './db/database';
import { teaSpeak } from './teaspeak/connector';
import { botEngine } from './bots/botEngine';

import authRoutes from './routes/auth';
import serverRoutes from './routes/server';
import botsRoutes from './routes/bots';
import musicRoutes from './routes/music';
import settingsRoutes from './routes/settings';
import publicPlayerRoutes from './routes/publicPlayer';

initDatabase();

const app = express();
app.use(cors());
app.use(express.json({ limit: '30mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'teamanager-backend', teaspeak: teaSpeak.getStatus() });
});

app.use('/api/auth', authRoutes);
app.use('/api/server', serverRoutes);
app.use('/api/bots', botsRoutes);
app.use('/api/music', musicRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/public/player', publicPlayerRoutes);

const staticCandidates = [
  process.env.FRONTEND_DIST_PATH || '',
  path.join(process.cwd(), 'public'),
  path.join(__dirname, '..', 'public'),
  path.join(__dirname, '..', '..', 'frontend', 'dist'),
].filter(Boolean);

const staticDir = staticCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')));
if (staticDir) {
  app.use(express.static(staticDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    res.sendFile(path.join(staticDir, 'index.html'));
  });
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcast(payload: unknown) {
  const msg = JSON.stringify(payload);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  });
}

teaSpeak.on('error', (err: any) => {
  console.warn(`[TeaSpeak] Connection error: ${err?.message || err}`);
});
teaSpeak.on('status', (s) => broadcast({ type: 'teaspeak_status', data: s }));
teaSpeak.on('notify', (n) => broadcast({ type: 'teaspeak_notify', data: n }));
botEngine.on('bot_update', (u) => broadcast({ type: 'bot_update', data: u }));
botEngine.on('log', (l) => broadcast({ type: 'bot_log', data: l }));

server.listen(config.port, '0.0.0.0', async () => {
  console.log(`[TeaManager] Listening on 0.0.0.0:${config.port} (static: ${staticDir || 'disabled'})`);
  await teaSpeak.initialize().catch((err) => {
    console.warn(`[TeaManager] Initial TeaSpeak connection pending: ${err.message}`);
  });
  botEngine.init();
});
