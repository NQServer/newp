import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database';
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
router.use(requireAuth);

router.get('/states', (_req, res) => {
  const musicBots = botEngine.listBots().filter((b) => b.type === 'music');
  const states = musicBots.map((b) => getMusicRuntimeState(b.id, b.config as MusicBotConfig));
  res.json({ states, activeCount: getAllMusicRuntimeStates().filter((s) => s.isPlaying).length });
});

router.post('/teaspeak-bot', async (req, res) => {
  try {
    const { channelId } = req.body || {};
    const result = await teaSpeak.createMusicBot(channelId);
    res.json({ ok: result.ok, data: result.data, message: result.message });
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

export default router;
