import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import path from 'path';
import { db, audioDir } from '../db/database';
import { requireAuth } from '../middleware/auth';
import { botEngine } from '../bots/botEngine';
import { voiceClientManager } from '../teaspeak/voiceClientManager';
import {
  controlMusicBot,
  getAllMusicRuntimeStates,
  getMusicRuntimeState,
  checkEmptyAndAutoPauseResume,
  MusicBotConfig,
} from '../bots/musicBot';

const router = Router();

router.get('/stream/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename);
  const fullPath = path.join(audioDir, safeName);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Audio file not found' });
  }
  res.sendFile(fullPath);
});

router.use(requireAuth);

router.get('/states', (_req, res) => {
  const musicBots = botEngine.listBots().filter((b) => b.type === 'music');
  const states = musicBots.map((b) => getMusicRuntimeState(b.id, b.config as MusicBotConfig));
  res.json({ states, activeCount: getAllMusicRuntimeStates().filter((s) => s.isPlaying).length });
});

router.post('/:botId/spawn', async (req, res) => {
  const bot = botEngine.getBot(req.params.botId);
  if (!bot || bot.type !== 'music') {
    return res.status(404).json({ error: 'Music bot not found' });
  }
  const cfg = bot.config as MusicBotConfig;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const hostHeader = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const detectedBaseUrl = hostHeader ? `${proto}://${hostHeader}` : (cfg as any).panelBaseUrl || '';
  botEngine.log(bot.id, 'info', `[${bot.name}] Connecting as normal client to channel #${cfg.channelId || '1'}...`);
  try {
    const connected = await voiceClientManager.connectBotClient({
      botId: bot.id,
      nickname: cfg.idleNickname || cfg.nickname || bot.name,
      serverAddress: cfg.serverAddress,
      channelId: cfg.channelId,
      channelPassword: cfg.channelPassword,
      serverPassword: cfg.serverPassword,
      securityLevel: cfg.securityLevel,
      identityString: cfg.identityString,
      onLog: (m) => botEngine.log(bot.id, 'info', `[${bot.name}] ${m}`),
      onDisconnected: (reason) => {
        botEngine.log(bot.id, 'warn', `[${bot.name}] Client disconnected: ${reason}`);
      },
      onChannelActivity: () => {
        const fresh = botEngine.getBot(bot.id);
        if (fresh) {
          checkEmptyAndAutoPauseResume(bot.id, fresh.config as MusicBotConfig)
            .then((m) => { if (m) botEngine.log(bot.id, 'info', `[${bot.name}] ${m}`); })
            .catch(() => {});
        }
      },
      onTextMessage: async (msg) => {
        const prefix = cfg.commandPrefix || '!';
        if (!cfg.chatCommandsEnabled || !msg.message.startsWith(prefix)) return;
        const parts = msg.message.slice(prefix.length).trim().split(/\s+/);
        const cmd = (parts[0] || '').toLowerCase();
        const arg = parts.slice(1).join(' ');
        try {
          if ((cmd === 'play' || cmd === 'yt') && arg) {
            await controlMusicBot(bot.id, cfg, 'play', { url: arg });
          } else if (cmd === 'radio' && arg) {
            await controlMusicBot(bot.id, cfg, 'radio', { url: arg });
          } else if (cmd === 'skip' || cmd === 'next') {
            await controlMusicBot(bot.id, cfg, 'next');
          } else if (cmd === 'prev') {
            await controlMusicBot(bot.id, cfg, 'prev');
          } else if (cmd === 'pause') {
            await controlMusicBot(bot.id, cfg, 'pause');
          } else if (cmd === 'resume') {
            await controlMusicBot(bot.id, cfg, 'resume');
          } else if (cmd === 'stop') {
            await controlMusicBot(bot.id, cfg, 'stop');
          } else if ((cmd === 'vol' || cmd === 'volume') && arg) {
            await controlMusicBot(bot.id, cfg, 'volume', { volume: parseInt(arg, 10) });
          } else if (cmd === 'link') {
            const freshBot = botEngine.getBot(bot.id);
            const fCfg = (freshBot?.config || cfg) as any;
            const allowed = await voiceClientManager.isClientRankedOrAllowed(
              bot.id,
              msg.invokerId,
              fCfg.allowedGroupIds
            );
            if (!allowed) {
              await voiceClientManager.sendPrivateMessage(
                bot.id,
                msg.invokerId,
                '⛔ Only admins and ranked users can request the player link.'
              );
              return;
            }
            if (!fCfg.userPanelEnabled) {
              await voiceClientManager.sendPrivateMessage(
                bot.id,
                msg.invokerId,
                'ℹ️ User player panel is not enabled for this bot yet.'
              );
              return;
            }
            const slug = (fCfg.userPanelSlug || bot.id).trim();
            const base = (fCfg.panelBaseUrl || process.env.PUBLIC_URL || '').replace(/\/$/, '');
            const url = base ? `${base}/player/${encodeURIComponent(slug)}` : `/player/${encodeURIComponent(slug)}`;
            await voiceClientManager.sendPrivateMessage(
              bot.id,
              msg.invokerId,
              `🔗 MusicBot Player Panel: ${url}`
            );
          }
        } catch (err: any) {
          botEngine.log(bot.id, 'error', `[${bot.name}] Chat command error: ${err.message}`);
        }
      },
    });

    const nextCfg: MusicBotConfig = {
      ...cfg,
      teaspeakClientId: connected.clid,
      identityString: connected.identityString,
      shouldBeConnected: true,
      panelBaseUrl: detectedBaseUrl || (cfg as any).panelBaseUrl || '',
    } as any;
    db.prepare("UPDATE bots SET config_json = ?, last_error = '' WHERE id = ?").run(
      JSON.stringify(nextCfg),
      bot.id
    );
    const st = getMusicRuntimeState(bot.id, nextCfg);
    st.connectedToServer = true;

    await botEngine.ensureBotLoop(bot.id, true);
    botEngine.log(bot.id, 'info', `[${bot.name}] Connected as normal client (clid=${connected.clid}) in channel #${cfg.channelId}`);
    res.json({ ok: true, spawned: connected, bot: botEngine.getBot(bot.id) });
  } catch (err: any) {
    db.prepare('UPDATE bots SET last_error = ? WHERE id = ?').run(err.message, bot.id);
    botEngine.log(bot.id, 'error', `[${bot.name}] Connect failed: ${err.message}`);
    res.status(502).json({ error: err.message });
  }
});

router.post('/:botId/disconnect', async (req, res) => {
  const bot = botEngine.getBot(req.params.botId);
  if (!bot || bot.type !== 'music') {
    return res.status(404).json({ error: 'Music bot not found' });
  }
  const cfg = bot.config as MusicBotConfig;
  try {
    await controlMusicBot(bot.id, cfg, 'stop').catch(() => {});
    botEngine.stopBot(bot.id);
    await voiceClientManager.disconnectBotClient(bot.id);
    const nextCfg: MusicBotConfig = {
      ...cfg,
      teaspeakBotId: '',
      teaspeakClientId: '',
      shouldBeConnected: false,
    };
    db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(
      JSON.stringify(nextCfg),
      bot.id
    );
    const st = getMusicRuntimeState(bot.id, nextCfg);
    st.connectedToServer = false;
    st.isPlaying = false;
    st.isPaused = false;

    botEngine.log(bot.id, 'info', `[${bot.name}] Disconnected from server`);
    res.json({ ok: true, bot: botEngine.getBot(bot.id) });
  } catch (err: any) {
    botEngine.log(bot.id, 'error', `[${bot.name}] Disconnect failed: ${err.message}`);
    res.status(502).json({ error: err.message });
  }
});

router.post('/:botId/control', async (req, res) => {
  const bot = botEngine.getBot(req.params.botId);
  if (!bot || bot.type !== 'music') {
    return res.status(404).json({ error: 'Music bot not found' });
  }
  const { action, payload } = req.body || {};
  try {
    const state = await controlMusicBot(bot.id, bot.config as MusicBotConfig, action, payload);
    res.json({ state });
  } catch (err: any) {
    botEngine.log(bot.id, 'error', `[${bot.name}] Control (${action}) failed: ${err.message}`);
    res.status(400).json({ error: err.message });
  }
});

// ==================== Playlists ====================

router.get('/playlists', (_req, res) => {
  const playlists = db.prepare('SELECT * FROM playlists ORDER BY created_at DESC').all() as any[];
  const withTracks = playlists.map((pl) => ({
    ...pl,
    loop: Boolean(pl.loop),
    shuffle: Boolean(pl.shuffle),
    is_autodj_default: Boolean(pl.is_autodj_default),
    tracks: db
      .prepare('SELECT * FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC')
      .all(pl.id),
  }));
  res.json({ playlists: withTracks });
});

router.post('/playlists', (req, res) => {
  const { name, description = '', loop = true, shuffle = false, is_autodj_default = false } =
    req.body || {};
  if (!name) return res.status(400).json({ error: 'Playlist name is required' });

  const id = `pl_${uuidv4().slice(0, 8)}`;
  if (is_autodj_default) {
    db.prepare('UPDATE playlists SET is_autodj_default = 0').run();
  }
  db.prepare(
    'INSERT INTO playlists (id, name, description, loop, shuffle, is_autodj_default) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, name, description, loop ? 1 : 0, shuffle ? 1 : 0, is_autodj_default ? 1 : 0);

  res.status(201).json({ id, name });
});

router.delete('/playlists/:id', (req, res) => {
  db.prepare('DELETE FROM playlists WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

router.post('/playlists/:id/tracks', (req, res) => {
  const { title, artist = '', url, source_type = 'youtube', duration_sec = 0 } = req.body || {};
  if (!url) return res.status(400).json({ error: 'Track URL is required' });

  const maxPos = db
    .prepare('SELECT COALESCE(MAX(position), -1) as m FROM playlist_tracks WHERE playlist_id = ?')
    .get(req.params.id) as { m: number };

  const trackId = `trk_${uuidv4().slice(0, 8)}`;
  db.prepare(
    'INSERT INTO playlist_tracks (id, playlist_id, title, artist, url, source_type, duration_sec, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    trackId,
    req.params.id,
    title || url,
    artist,
    url,
    source_type,
    duration_sec,
    maxPos.m + 1
  );

  res.status(201).json({ id: trackId });
});

router.delete('/playlists/:id/tracks/:trackId', (req, res) => {
  db.prepare('DELETE FROM playlist_tracks WHERE id = ? AND playlist_id = ?').run(
    req.params.trackId,
    req.params.id
  );
  res.json({ ok: true });
});

// ==================== Radio Stations ====================

router.get('/radios', (_req, res) => {
  const radios = db.prepare('SELECT * FROM radio_stations ORDER BY created_at DESC').all();
  res.json({ radios });
});

router.post('/radios', (req, res) => {
  const { name, genre = 'Live Radio', url, bitrate = '128kbps', country = 'Global' } = req.body || {};
  if (!name || !url) return res.status(400).json({ error: 'Radio name and URL are required' });
  const id = `rad_${uuidv4().slice(0, 8)}`;
  db.prepare(
    'INSERT INTO radio_stations (id, name, genre, url, bitrate, country) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, name, genre, url, bitrate, country);
  res.status(201).json({ id, name, genre, url, bitrate, country });
});

router.delete('/radios/:id', (req, res) => {
  db.prepare('DELETE FROM radio_stations WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ==================== Local Audio Uploads ====================

router.get('/audio', (_req, res) => {
  const files = db.prepare('SELECT * FROM audio_files ORDER BY created_at DESC').all();
  res.json({ files });
});

router.post('/audio/upload', (req, res) => {
  const { filename, mimeType = 'audio/mpeg', base64 } = req.body || {};
  if (!filename || !base64) {
    return res.status(400).json({ error: 'filename and base64 audio data are required' });
  }
  const ext = path.extname(filename).toLowerCase() || '.mp3';
  const id = `aud_${uuidv4().slice(0, 8)}`;
  const storedName = `${id}${ext}`;
  const cleanB64 = String(base64).replace(/^data:[^;]+;base64,/, '');
  const buf = Buffer.from(cleanB64, 'base64');

  fs.writeFileSync(path.join(audioDir, storedName), buf);
  db.prepare(
    'INSERT INTO audio_files (id, filename, original_name, mime_type, size_bytes) VALUES (?, ?, ?, ?, ?)'
  ).run(id, storedName, filename, mimeType, buf.length);

  res.status(201).json({
    id,
    filename: storedName,
    original_name: filename,
    size_bytes: buf.length,
    streamPath: `/api/music/stream/${storedName}`,
  });
});

router.delete('/audio/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM audio_files WHERE id = ?').get(req.params.id) as any;
  if (row) {
    const p = path.join(audioDir, row.filename);
    if (fs.existsSync(p)) fs.unlinkSync(p);
    db.prepare('DELETE FROM audio_files WHERE id = ?').run(req.params.id);
  }
  res.json({ ok: true });
});

export default router;
