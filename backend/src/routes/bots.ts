import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database';
import { requireAuth } from '../middleware/auth';
import { botEngine } from '../bots/botEngine';
import { formatClockTemplate, ClockBotConfig } from '../bots/clockBot';
import { voiceClientManager } from '../teaspeak/voiceClientManager';
import { applyLiveMusicConfig, MusicBotConfig } from '../bots/musicBot';

const router = Router();
router.use(requireAuth);

router.get('/', (_req, res) => {
  res.json({ bots: botEngine.listBots() });
});

router.post('/clock-preview', (req, res) => {
  const cfg = req.body as ClockBotConfig;
  const preview = formatClockTemplate(cfg, 24, 128);
  res.json({ preview });
});

router.post('/', async (req, res) => {
  const { name, type, config = {}, enabled = false } = req.body || {};
  if (!name || !type) {
    return res.status(400).json({ error: 'Bot name and type are required' });
  }

  const id = `bot_${uuidv4().slice(0, 8)}`;
  db.prepare(
    'INSERT INTO bots (id, name, type, enabled, status, config_json) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, name, type, enabled ? 1 : 0, 'stopped', JSON.stringify(config));

  if (enabled) {
    await botEngine.startBot(id).catch(() => {});
  }

  res.status(201).json({ bot: botEngine.getBot(id) });
});

router.put('/:id', async (req, res) => {
  const existing = botEngine.getBot(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Bot not found' });

  const { name, config, enabled } = req.body || {};
  const nextName = name ?? existing.name;
  const nextConfig = config
    ? {
        ...config,
        identityString:
          config.identityString && config.identityString !== '[object Object]'
            ? config.identityString
            : existing.config?.identityString,
        panelBaseUrl:
          config.panelBaseUrl ||
          existing.config?.panelBaseUrl ||
          (req.get('host')
            ? `${String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim()}://${String(req.headers['x-forwarded-host'] || req.get('host')).split(',')[0].trim()}`
            : ''),
      }
    : existing.config;
  const nextEnabled = typeof enabled === 'boolean' ? enabled : existing.enabled;

  db.prepare('UPDATE bots SET name = ?, config_json = ?, enabled = ? WHERE id = ?').run(
    nextName,
    JSON.stringify(nextConfig),
    nextEnabled ? 1 : 0,
    existing.id
  );

  if (existing.type === 'music') {
    await applyLiveMusicConfig(
      existing.id,
      existing.config as MusicBotConfig,
      nextConfig as MusicBotConfig
    );
    if (voiceClientManager.isConnected(existing.id)) {
      await botEngine.ensureBotLoop(existing.id, false).catch(() => {});
    }
  } else if (nextEnabled) {
    await botEngine.startBot(existing.id).catch(() => {});
  } else {
    botEngine.stopBot(existing.id);
  }

  res.json({ bot: botEngine.getBot(existing.id) });
});

router.post('/:id/start', async (req, res) => {
  try {
    await botEngine.startBot(req.params.id);
    res.json({ bot: botEngine.getBot(req.params.id) });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/stop', (req, res) => {
  botEngine.stopBot(req.params.id);
  res.json({ bot: botEngine.getBot(req.params.id) });
});

router.delete('/:id', (req, res) => {
  botEngine.stopBot(req.params.id);
  db.prepare('DELETE FROM bot_identities WHERE bot_id = ?').run(req.params.id);
  db.prepare('DELETE FROM bots WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});


router.post('/:id/welcome-connect', async (req, res) => {
  const bot = botEngine.getBot(req.params.id);
  if (!bot) return res.status(404).json({ error: 'Bot not found' });

  const cfg = bot.config || {};
  const chId = cfg.welcomeChannelId || '1';
  const nick = cfg.welcomeBotNickname || bot.name || 'Jacob Welcome';

  botEngine.log(bot.id, 'info', `[${bot.name}] Connecting physical Welcome Bot "${nick}" as normal client to #${chId}...`);
  try {
    const connected = await voiceClientManager.connectBotClient({
      botId: bot.id,
      nickname: nick,
      channelId: chId,
      identityString: cfg.identityString,
      onDisconnected: (reason) => {
        botEngine.log(bot.id, 'warn', `[${bot.name}] Welcome Bot disconnected: ${reason}`);
      },
    });

    const nextCfg = {
      ...cfg,
      welcomeBotClientId: connected.clid,
      identityString: connected.identityString,
      welcomeBotConnected: true,
    };
    db.prepare("UPDATE bots SET config_json = ?, last_error = '' WHERE id = ?").run(
      JSON.stringify(nextCfg),
      bot.id
    );
    botEngine.log(bot.id, 'info', `[${bot.name}] Physical Welcome Bot connected as normal client (clid=${connected.clid})`);
    res.json({ ok: true, bot: botEngine.getBot(bot.id) });
  } catch (err: any) {
    db.prepare('UPDATE bots SET last_error = ? WHERE id = ?').run(err.message, bot.id);
    botEngine.log(bot.id, 'error', `[${bot.name}] Welcome Bot connect failed: ${err.message}`);
    res.status(502).json({ error: err.message });
  }
});

router.post('/:id/welcome-disconnect', async (req, res) => {
  const bot = botEngine.getBot(req.params.id);
  if (!bot) return res.status(404).json({ error: 'Bot not found' });

  const cfg = bot.config || {};
  try {
    await voiceClientManager.disconnectBotClient(bot.id);
    const nextCfg = {
      ...cfg,
      welcomeBotId: '',
      welcomeBotClientId: '',
      welcomeBotConnected: false,
    };
    db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(JSON.stringify(nextCfg), bot.id);
    botEngine.log(bot.id, 'info', `[${bot.name}] Physical Welcome Bot disconnected`);
    res.json({ ok: true, bot: botEngine.getBot(bot.id) });
  } catch (err: any) {
    botEngine.log(bot.id, 'error', `[${bot.name}] Welcome Bot disconnect failed: ${err.message}`);
    res.status(502).json({ error: err.message });
  }
});

router.get('/logs', (_req, res) => {
  const logs = db.prepare('SELECT * FROM bot_logs ORDER BY id DESC LIMIT 100').all();
  res.json({ logs });
});

export default router;
