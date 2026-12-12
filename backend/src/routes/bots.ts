import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database';
import { requireAuth } from '../middleware/auth';
import { botEngine } from '../bots/botEngine';
import { formatClockTemplate, ClockBotConfig } from '../bots/clockBot';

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
  const nextConfig = config ?? existing.config;
  const nextEnabled = typeof enabled === 'boolean' ? enabled : existing.enabled;

  db.prepare('UPDATE bots SET name = ?, config_json = ?, enabled = ? WHERE id = ?').run(
    nextName,
    JSON.stringify(nextConfig),
    nextEnabled ? 1 : 0,
    existing.id
  );

  if (nextEnabled) {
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
  db.prepare('DELETE FROM bots WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

router.get('/logs', (_req, res) => {
  const logs = db.prepare('SELECT * FROM bot_logs ORDER BY id DESC LIMIT 100').all();
  res.json({ logs });
});

export default router;
