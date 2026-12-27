import { Router, Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config';
import { db, audioDir } from '../db/database';
import { botEngine } from '../bots/botEngine';
import { teaSpeak } from '../teaspeak/connector';
import { voiceClientManager } from '../teaspeak/voiceClientManager';
import {
  applyLiveMusicConfig,
  connectMusicBotClient,
  controlMusicBot,
  getMusicRuntimeState,
  MusicBotConfig,
} from '../bots/musicBot';

const router = Router();

function findBotBySlug(slug: string) {
  const clean = decodeURIComponent(slug || '').trim().toLowerCase();
  if (!clean) return null;
  const musicBots = botEngine.listBots().filter((b) => b.type === 'music');
  return (
    musicBots.find((b) => {
      const cfg = (b.config || {}) as MusicBotConfig;
      const botSlug = (cfg.userPanelSlug || '').trim().toLowerCase();
      return (botSlug && botSlug === clean) || b.id.toLowerCase() === clean;
    }) || null
  );
}

interface PlayerRequest extends Request {
  playerBot?: ReturnType<typeof botEngine.getBot>;
}

function requirePlayerAuth(req: PlayerRequest, res: Response, next: NextFunction) {
  const bot = findBotBySlug(req.params.slug);
  if (!bot) return res.status(404).json({ error: 'موزیک‌بات پیدا نشد.' });
  const cfg = (bot.config || {}) as MusicBotConfig;
  if (!cfg.userPanelEnabled) {
    return res.status(403).json({ error: 'پنل کاربری برای این موزیک‌بات فعال نیست.' });
  }

  req.playerBot = bot;

  // If no password is set, allow directly
  if (!cfg.userPanelPassword) {
    return next();
  }

  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    return res.status(401).json({ error: 'لطفاً رمز عبور را وارد کنید.' });
  }

  try {
    const decoded = jwt.verify(token, config.jwtSecret) as { scope?: string; botId?: string };
    if (decoded.scope !== 'bot_player' || decoded.botId !== bot.id) {
      return res.status(401).json({ error: 'توکن معتبر برای این بات نیست.' });
    }
    next();
  } catch {
    return res.status(401).json({ error: 'نشست منقضی شده است. دوباره رمز را وارد کنید.' });
  }
}

router.get('/:slug/info', (req, res) => {
  const bot = findBotBySlug(req.params.slug);
  if (!bot) {
    return res.status(404).json({ error: 'موزیک‌بات پیدا نشد.' });
  }
  const cfg = (bot.config || {}) as MusicBotConfig;
  if (!cfg.userPanelEnabled) {
    return res.status(403).json({ error: 'پنل کاربری برای این موزیک‌بات فعال نشده است.' });
  }
  const st = getMusicRuntimeState(bot.id, cfg);
  res.json({
    botId: bot.id,
    botName: cfg.nickname || bot.name,
    channelId: cfg.channelId || '1',
    connectedToServer: st.connectedToServer,
    requiresPassword: Boolean(cfg.userPanelPassword),
  });
});

router.post('/:slug/auth', (req, res) => {
  const bot = findBotBySlug(req.params.slug);
  if (!bot) {
    return res.status(404).json({ error: 'موزیک‌بات پیدا نشد.' });
  }
  const cfg = (bot.config || {}) as MusicBotConfig;
  if (!cfg.userPanelEnabled) {
    return res.status(403).json({ error: 'پنل کاربری برای این موزیک‌بات فعال نشده است.' });
  }
  const { password = '' } = req.body || {};
  if (cfg.userPanelPassword && password !== cfg.userPanelPassword) {
    return res.status(401).json({ error: 'رمز عبور اشتباه است.' });
  }

  const token = jwt.sign(
    { scope: 'bot_player', botId: bot.id },
    config.jwtSecret,
    { expiresIn: '12h' }
  );
  res.json({ token, botName: cfg.nickname || bot.name });
});

router.get('/:slug/state', requirePlayerAuth, (req: PlayerRequest, res) => {
  const bot = req.playerBot!;
  const cfg = (bot.config || {}) as MusicBotConfig;
  const state = getMusicRuntimeState(bot.id, cfg);

  const playlists = db
    .prepare("SELECT * FROM playlists WHERE owner_bot_id = '' OR owner_bot_id = ? ORDER BY created_at DESC")
    .all(bot.id) as any[];
  const withTracks = playlists.map((pl) => ({
    id: pl.id,
    name: pl.name,
    description: pl.description,
    owner_bot_id: pl.owner_bot_id || '',
    is_personal: pl.owner_bot_id === bot.id,
    is_autodj_default: Boolean(pl.is_autodj_default),
    tracks: db
      .prepare('SELECT id, title, artist, url, source_type, duration_sec FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC')
      .all(pl.id),
  }));

  const radios = db
    .prepare('SELECT id, name, genre, url, bitrate FROM radio_stations ORDER BY created_at DESC')
    .all();

  const audioFiles = db
    .prepare('SELECT id, filename, original_name, mime_type, size_bytes FROM audio_files WHERE owner_bot_id = ? ORDER BY created_at DESC')
    .all(bot.id);

  res.json({
    botName: cfg.nickname || bot.name,
    state,
    audioConfig: {
      audioQuality: cfg.audioQuality || 'high',
      eqPreset: cfg.eqPreset || 'flat',
      eqBass: Number(cfg.eqBass ?? 0),
      eqLowMid: Number(cfg.eqLowMid ?? 0),
      eqMid: Number(cfg.eqMid ?? 0),
      eqHighMid: Number(cfg.eqHighMid ?? 0),
      eqTreble: Number(cfg.eqTreble ?? 0),
      loudnorm: cfg.loudnorm ?? true,
      maxVolume: cfg.maxVolume ?? 100,
    },
    adminUids: Array.isArray(cfg.adminUids) ? cfg.adminUids : [],
    allowedGroupIds: Array.isArray(cfg.allowedGroupIds) ? cfg.allowedGroupIds : [],
    connectionConfig: {
      customConnectionEnabled: Boolean(cfg.customConnectionEnabled),
      serverAddress: cfg.serverAddress || '',
    },
    defaultPlaylistId: cfg.autoDjPlaylistId || '',
    playlists: withTracks,
    radios,
    audioFiles,
  });
});

const ALLOWED_ACTIONS = new Set(['play', 'radio', 'pause', 'resume', 'stop', 'next', 'prev', 'volume', 'audio', 'admins', 'connection']);

router.post('/:slug/control', requirePlayerAuth, async (req: PlayerRequest, res) => {
  const bot = req.playerBot!;
  const cfg = (bot.config || {}) as MusicBotConfig;
  const { action, payload } = req.body || {};

  if (!ALLOWED_ACTIONS.has(action)) {
    return res.status(403).json({ error: 'دسترسی به این عملیات در پنل کاربری مجاز نیست.' });
  }

  try {
    if (action === 'audio') {
      const clampDb = (v: any) => Math.max(-12, Math.min(12, Number(v) || 0));
      const allowedQualities = new Set(['low', 'medium', 'high', 'studio']);
      const nextCfg: MusicBotConfig = {
        ...cfg,
        audioQuality: allowedQualities.has(payload?.audioQuality) ? payload.audioQuality : (cfg.audioQuality || 'high'),
        eqPreset: String(payload?.eqPreset || cfg.eqPreset || 'flat'),
        eqBass: clampDb(payload?.eqBass ?? cfg.eqBass),
        eqLowMid: clampDb(payload?.eqLowMid ?? cfg.eqLowMid),
        eqMid: clampDb(payload?.eqMid ?? cfg.eqMid),
        eqHighMid: clampDb(payload?.eqHighMid ?? cfg.eqHighMid),
        eqTreble: clampDb(payload?.eqTreble ?? cfg.eqTreble),
        loudnorm: typeof payload?.loudnorm === 'boolean' ? payload.loudnorm : (cfg.loudnorm ?? true),
      };
      db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(JSON.stringify(nextCfg), bot.id);
      await applyLiveMusicConfig(bot.id, cfg, nextCfg);
      const state = getMusicRuntimeState(bot.id, nextCfg);
      return res.json({ state });
    }

    if (action === 'admins') {
      const toList = (val: any) =>
        Array.isArray(val)
          ? val.map((v) => String(v).trim()).filter(Boolean)
          : String(val || '')
              .split(/[\n,]/)
              .map((v) => v.trim())
              .filter(Boolean);
      const nextCfg: MusicBotConfig = {
        ...cfg,
        adminUids: toList(payload?.adminUids),
        allowedGroupIds: toList(payload?.allowedGroupIds),
      };
      db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(JSON.stringify(nextCfg), bot.id);
      return res.json({
        ok: true,
        adminUids: nextCfg.adminUids,
        allowedGroupIds: nextCfg.allowedGroupIds,
      });
    }

    if (action === 'connection') {
      const enabled = Boolean(payload?.customConnectionEnabled);
      const addr = String(payload?.serverAddress || '').trim();
      if (enabled && !addr) {
        return res.status(400).json({ error: 'آی‌پی و پورت سرور مقصد را وارد کنید (مثال: 92.114.50.45:9988).' });
      }
      const nextCfg: MusicBotConfig = {
        ...cfg,
        customConnectionEnabled: enabled,
        serverAddress: enabled ? addr : '',
      };
      db.prepare("UPDATE bots SET config_json = ?, last_error = '' WHERE id = ?").run(
        JSON.stringify(nextCfg),
        bot.id
      );

      let reconnected = false;
      let reconnectError = '';
      if (payload?.reconnect !== false) {
        try {
          const connected = await connectMusicBotClient(
            bot.id,
            nextCfg,
            (level, text) => botEngine.log(bot.id, level, `[${bot.name}] ${text}`)
          );
          const afterCfg: MusicBotConfig = {
            ...nextCfg,
            teaspeakClientId: connected.clid,
            identityString: connected.identityString,
            shouldBeConnected: true,
          };
          db.prepare("UPDATE bots SET config_json = ?, last_error = '' WHERE id = ?").run(
            JSON.stringify(afterCfg),
            bot.id
          );
          await botEngine.ensureBotLoop(bot.id, false).catch(() => {});
          reconnected = true;
        } catch (err: any) {
          reconnectError = err?.message || 'Reconnect failed';
          db.prepare('UPDATE bots SET last_error = ? WHERE id = ?').run(reconnectError, bot.id);
        }
      }

      const state = getMusicRuntimeState(bot.id, nextCfg);
      return res.json({
        ok: true,
        reconnected,
        reconnectError: reconnectError || undefined,
        connectionConfig: {
          customConnectionEnabled: Boolean(nextCfg.customConnectionEnabled),
          serverAddress: nextCfg.serverAddress || '',
        },
        state,
      });
    }

    const state = await controlMusicBot(bot.id, cfg, action, payload);
    res.json({ state });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ==================== Personal Playlists & Audio Uploads (Bot-Scoped) ====================

router.post('/:slug/playlists', requirePlayerAuth, (req: PlayerRequest, res) => {
  const bot = req.playerBot!;
  const { name, description = '' } = req.body || {};
  const cleanName = String(name || '').trim();
  if (!cleanName) return res.status(400).json({ error: 'نام پلی‌لیست الزامی است.' });
  const id = `pl_${uuidv4().slice(0, 8)}`;
  db.prepare(
    'INSERT INTO playlists (id, name, description, loop, shuffle, is_autodj_default, owner_bot_id) VALUES (?, ?, ?, 1, 0, 0, ?)'
  ).run(id, cleanName.slice(0, 60), String(description || '').slice(0, 120), bot.id);
  res.status(201).json({ id, name: cleanName });
});

router.delete('/:slug/playlists/:id', requirePlayerAuth, (req: PlayerRequest, res) => {
  const bot = req.playerBot!;
  const info = db
    .prepare('DELETE FROM playlists WHERE id = ? AND owner_bot_id = ?')
    .run(req.params.id, bot.id);
  if (info.changes === 0) return res.status(404).json({ error: 'پلی‌لیست شخصی پیدا نشد.' });
  res.json({ ok: true });
});

router.post('/:slug/playlists/:id/tracks', requirePlayerAuth, (req: PlayerRequest, res) => {
  const bot = req.playerBot!;
  const pl = db
    .prepare('SELECT id FROM playlists WHERE id = ? AND owner_bot_id = ?')
    .get(req.params.id, bot.id) as { id: string } | undefined;
  if (!pl) return res.status(404).json({ error: 'فقط امکان افزودن به پلی‌لیست شخصی این بات وجود دارد.' });

  const { title, artist = '', url, source_type = 'youtube' } = req.body || {};
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return res.status(400).json({ error: 'لینک موزیک الزامی است.' });

  const maxPos = db
    .prepare('SELECT COALESCE(MAX(position), -1) as m FROM playlist_tracks WHERE playlist_id = ?')
    .get(pl.id) as { m: number };
  const trackId = `trk_${uuidv4().slice(0, 8)}`;
  db.prepare(
    'INSERT INTO playlist_tracks (id, playlist_id, title, artist, url, source_type, duration_sec, position) VALUES (?, ?, ?, ?, ?, ?, 0, ?)'
  ).run(trackId, pl.id, String(title || cleanUrl).trim().slice(0, 100), String(artist || '').trim().slice(0, 60), cleanUrl, source_type, maxPos.m + 1);
  res.status(201).json({ id: trackId });
});

router.delete('/:slug/playlists/:id/tracks/:trackId', requirePlayerAuth, (req: PlayerRequest, res) => {
  const bot = req.playerBot!;
  const pl = db
    .prepare('SELECT id FROM playlists WHERE id = ? AND owner_bot_id = ?')
    .get(req.params.id, bot.id) as { id: string } | undefined;
  if (!pl) return res.status(404).json({ error: 'پلی‌لیست شخصی پیدا نشد.' });
  db.prepare('DELETE FROM playlist_tracks WHERE id = ? AND playlist_id = ?').run(req.params.trackId, pl.id);
  res.json({ ok: true });
});

router.post('/:slug/audio/upload', requirePlayerAuth, (req: PlayerRequest, res) => {
  const bot = req.playerBot!;
  const { filename, title = '', mimeType = 'audio/mpeg', base64, playlistId = '' } = req.body || {};
  if (!filename || !base64) {
    return res.status(400).json({ error: 'فایل صوتی الزامی است.' });
  }
  const cleanB64 = String(base64).replace(/^data:[^;]+;base64,/, '');
  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length > 25 * 1024 * 1024) {
    return res.status(400).json({ error: 'حداکثر حجم فایل مجاز ۲۵ مگابایت است.' });
  }
  const ext = path.extname(String(filename)).toLowerCase() || '.mp3';
  const allowedExts = new Set(['.mp3', '.ogg', '.opus', '.wav', '.flac', '.m4a', '.aac', '.webm']);
  if (!allowedExts.has(ext)) {
    return res.status(400).json({ error: 'فرمت فایل صوتی پشتیبانی نمی‌شود.' });
  }
  const id = `aud_${uuidv4().slice(0, 8)}`;
  const storedName = `${id}${ext}`;
  fs.writeFileSync(path.join(audioDir, storedName), buf);
  const displayName = String(title || filename).trim().slice(0, 100);
  db.prepare(
    'INSERT INTO audio_files (id, filename, original_name, mime_type, size_bytes, owner_bot_id) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, storedName, displayName, mimeType, buf.length, bot.id);

  const streamPath = `/api/music/stream/${storedName}`;
  if (playlistId) {
    const pl = db
      .prepare('SELECT id FROM playlists WHERE id = ? AND owner_bot_id = ?')
      .get(playlistId, bot.id) as { id: string } | undefined;
    if (pl) {
      const maxPos = db
        .prepare('SELECT COALESCE(MAX(position), -1) as m FROM playlist_tracks WHERE playlist_id = ?')
        .get(pl.id) as { m: number };
      db.prepare(
        'INSERT INTO playlist_tracks (id, playlist_id, title, artist, url, source_type, duration_sec, position) VALUES (?, ?, ?, ?, ?, ?, 0, ?)'
      ).run(`trk_${uuidv4().slice(0, 8)}`, pl.id, displayName.replace(/\.[^.]+$/, ''), '', streamPath, 'local', maxPos.m + 1);
    }
  }

  res.status(201).json({ id, filename: storedName, original_name: displayName, streamPath });
});

router.delete('/:slug/audio/:id', requirePlayerAuth, (req: PlayerRequest, res) => {
  const bot = req.playerBot!;
  const row = db
    .prepare('SELECT * FROM audio_files WHERE id = ? AND owner_bot_id = ?')
    .get(req.params.id, bot.id) as any;
  if (!row) return res.status(404).json({ error: 'فایل صوتی پیدا نشد.' });
  const p = path.join(audioDir, row.filename);
  if (fs.existsSync(p)) fs.unlinkSync(p);
  db.prepare('DELETE FROM audio_files WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

router.get('/:slug/channels', requirePlayerAuth, async (_req: PlayerRequest, res) => {
  const channels = await teaSpeak.getChannelList().catch(() => []);
  res.json({ channels: channels.map((c) => ({ cid: c.cid, channel_name: c.channel_name })) });
});

router.post('/:slug/move', requirePlayerAuth, async (req: PlayerRequest, res) => {
  const bot = req.playerBot!;
  const { channelId } = req.body || {};
  if (!channelId) return res.status(400).json({ error: 'آیدی چنل الزامی است.' });
  const ok = await voiceClientManager.moveBotToChannel(bot.id, String(channelId));
  if (!ok) return res.status(400).json({ error: 'انتقال بات به چنل ناموفق بود.' });
  const cfg = (bot.config || {}) as MusicBotConfig;
  db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(
    JSON.stringify({ ...cfg, channelId: String(channelId) }),
    bot.id
  );
  res.json({ ok: true, channelId: String(channelId) });
});

export default router;
