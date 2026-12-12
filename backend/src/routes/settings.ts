import { Router } from 'express';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { db, encryptSecret } from '../db/database';
import { requireAuth } from '../middleware/auth';
import { teaSpeak } from '../teaspeak/connector';

const router = Router();
router.use(requireAuth);

router.get('/server-profile', (_req, res) => {
  const profile = teaSpeak.getActiveProfile();
  if (!profile) return res.json({ profile: null });

  res.json({
    profile: {
      ...profile,
      queryPass: profile.queryPass ? '••••••••' : '',
      apiKey: profile.apiKey ? `${profile.apiKey.slice(0, 6)}••••••` : '',
      hasQueryPass: Boolean(profile.queryPass),
      hasApiKey: Boolean(profile.apiKey),
    },
  });
});

router.put('/server-profile', async (req, res) => {
  const current = teaSpeak.getActiveProfile();
  const {
    name,
    mode,
    host,
    sid,
    queryPort,
    queryUser,
    queryPass,
    webQueryUrl,
    apiKey,
    allowSelfSigned,
  } = req.body || {};

  const finalQueryPass =
    queryPass && !queryPass.includes('••••') ? queryPass : current?.queryPass || '';
  const finalApiKey = apiKey && !apiKey.includes('••••') ? apiKey : current?.apiKey || '';

  if (current) {
    db.prepare(`
      UPDATE server_profiles SET
        name = ?, mode = ?, host = ?, sid = ?, query_port = ?,
        query_user = ?, query_pass_enc = ?, webquery_url = ?,
        api_key_enc = ?, allow_self_signed = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      name ?? current.name,
      mode ?? current.mode,
      host ?? current.host,
      sid ?? current.sid,
      queryPort ?? current.queryPort,
      queryUser ?? current.queryUser,
      encryptSecret(finalQueryPass),
      webQueryUrl ?? current.webQueryUrl,
      encryptSecret(finalApiKey),
      allowSelfSigned === false ? 0 : 1,
      current.id
    );
  }

  await teaSpeak.initialize().catch(() => {});
  res.json({ ok: true, status: teaSpeak.getStatus() });
});

router.post('/test-connection', async (req, res) => {
  const current = teaSpeak.getActiveProfile();
  const body = req.body || {};
  const result = await teaSpeak.testConnection({
    host: body.host ?? current?.host,
    sid: body.sid ?? current?.sid ?? 1,
    queryPort: body.queryPort ?? current?.queryPort ?? 10101,
    queryUser: body.queryUser ?? current?.queryUser ?? 'serveradmin',
    queryPass:
      body.queryPass && !String(body.queryPass).includes('••••')
        ? body.queryPass
        : current?.queryPass,
    webQueryUrl: body.webQueryUrl ?? current?.webQueryUrl,
    apiKey:
      body.apiKey && !String(body.apiKey).includes('••••') ? body.apiKey : current?.apiKey,
    allowSelfSigned: body.allowSelfSigned ?? current?.allowSelfSigned ?? true,
  });
  res.json(result);
});

// ==================== TeaSpeak Server API Keys ====================

router.get('/teaspeak-apikeys', async (_req, res) => {
  try {
    const result = await teaSpeak.listTeaSpeakApiKeys();
    res.json({ ok: result.ok, keys: result.data, message: result.message });
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err.message, keys: [] });
  }
});

router.post('/teaspeak-apikeys', async (req, res) => {
  try {
    const { scope = 'manage', lifetime = 0 } = req.body || {};
    const result = await teaSpeak.createTeaSpeakApiKey(scope, lifetime);
    res.json({ ok: result.ok, data: result.data, message: result.message });
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

router.delete('/teaspeak-apikeys/:id', async (req, res) => {
  try {
    const result = await teaSpeak.deleteTeaSpeakApiKey(req.params.id);
    res.json({ ok: result.ok, message: result.message });
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

// ==================== Panel API Keys (for external integrations) ====================

router.get('/panel-apikeys', (_req, res) => {
  const keys = db
    .prepare('SELECT id, name, key_prefix, scope, created_at, last_used_at FROM panel_api_keys ORDER BY created_at DESC')
    .all();
  res.json({ keys });
});

router.post('/panel-apikeys', (req, res) => {
  const { name = 'External App', scope = 'manage' } = req.body || {};
  const rawKey = `tm_${crypto.randomBytes(24).toString('hex')}`;
  const hash = crypto.createHash('sha256').update(rawKey).digest('hex');
  const id = `pak_${uuidv4().slice(0, 8)}`;

  db.prepare(
    'INSERT INTO panel_api_keys (id, name, key_hash, key_prefix, scope) VALUES (?, ?, ?, ?, ?)'
  ).run(id, name, hash, rawKey.slice(0, 10), scope);

  res.status(201).json({ id, name, apiKey: rawKey, scope });
});

router.delete('/panel-apikeys/:id', (req, res) => {
  db.prepare('DELETE FROM panel_api_keys WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

export default router;
