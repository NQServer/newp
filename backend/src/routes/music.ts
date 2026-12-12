import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import path from 'path';
import { db, audioDir } from '../db/database';
import { requireAuth } from '../middleware/auth';
import { botEngine } from '../bots/botEngine';
import { teaSpeak } from '../teaspeak/connector';
import {
  controlMusicBot,
  getAllMusicRuntimeStates,
  getMusicRuntimeState,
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
  botEngine.log(bot.id, 'info', `[${bot.name}] Connecting MusicBot to channel #${cfg.channelId || '1'}...`);
  try {
    const spawned = await teaSpeak.spawnAndConfigureMusicBot({
      channelId: cfg.channelId,
      nickname: cfg.idleNickname || cfg.nickname || bot.name,
      description: cfg.description || `Jacob Panel MusicBot (${bot.name})`,
      volume: cfg.volume ?? 50,
      mode: cfg.mode || 'voice',
    });

    const nextCfg: MusicBotConfig = {
      ...cfg,
      teaspeakBotId: spawned.botId,
      teaspeakClientId: spawned.clid,
      shouldBeConnected: true,
    };
    db.prepare("UPDATE bots SET config_json = ?, last_error = '' WHERE id = ?").run(
      JSON.stringify(nextCfg),
      bot.id
    );
    const st = getMusicRuntimeState(bot.id, nextCfg);
    st.connectedToServer = true;

    botEngine.log(bot.id, 'info', `[${bot.name}] Connected to channel #${cfg.channelId} (botId=${spawned.botId}, clid=${spawned.clid})`);
    res.json({ ok: true, spawned, bot: botEngine.getBot(bot.id) });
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
    const targetId = cfg.teaspeakBotId || cfg.teaspeakClientId;
    if (targetId) {
      await teaSpeak.deleteMusicBot(targetId).catch(() => {});
    }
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

    botEngine.log(bot.id, 'info', `[${bot.name}] Disconnected from TeaSpeak server`);
    res.json({ ok: true, bot: botEngine.getBot(bot.id) });
  } catch (err: any) {
    botEngine.log(bot.id, 'error', `[${bot.name}] Disconnect failed: ${err.message}`);
    res.status(502).json({ error: err.message });
  }
});

router.post('/teaspeak-bot', async (req, res) => {
  try {
    const { channelId, nickname } = req.body || {};
    const result = await teaSpeak.spawnAndConfigureMusicBot({ channelId, nickname });
    res.json({ ok: true, data: result });
  } catch (err: any) {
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
