import { Router, Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { db } from '../db/database';
import { botEngine } from '../bots/botEngine';
import { applyLiveMusicConfig, controlMusicBot, getMusicRuntimeState, MusicBotConfig } from '../bots/musicBot';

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

  const playlists = db.prepare('SELECT * FROM playlists ORDER BY created_at DESC').all() as any[];
  const withTracks = playlists.map((pl) => ({
    id: pl.id,
    name: pl.name,
    description: pl.description,
    is_autodj_default: Boolean(pl.is_autodj_default),
    tracks: db
      .prepare('SELECT id, title, artist, url, source_type, duration_sec FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC')
      .all(pl.id),
  }));

  const radios = db
    .prepare('SELECT id, name, genre, url, bitrate FROM radio_stations ORDER BY created_at DESC')
    .all();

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
    defaultPlaylistId: cfg.autoDjPlaylistId || '',
    playlists: withTracks,
    radios,
  });
});

const ALLOWED_ACTIONS = new Set(['play', 'radio', 'pause', 'resume', 'stop', 'next', 'prev', 'volume', 'audio']);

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

    const state = await controlMusicBot(bot.id, cfg, action, payload);
    res.json({ state });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
