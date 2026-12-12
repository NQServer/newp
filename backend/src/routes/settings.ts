import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { config } from '../config';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { db, encryptSecret } from '../db/database';
import { requireAuth } from '../middleware/auth';
import { teaSpeak } from '../teaspeak/connector';
import { normalizeHostAndPort } from '../teaspeak/queryClient';

const router = Router();
router.use(requireAuth);

router.get('/server-profile', (_req, res) => {
  const profile = teaSpeak.getActiveProfile();
  if (!profile) return res.json({ profile: null });

  res.json({
    profile: {
      ...profile,
      queryPass: profile.queryPass ? '••••••••' : '',
      privilegeToken: profile.privilegeToken ? '••••••••' : '',
      apiKey: profile.apiKey ? `${profile.apiKey.slice(0, 6)}••••••` : '',
      hasQueryPass: Boolean(profile.queryPass),
      hasPrivilegeToken: Boolean(profile.privilegeToken),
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
    voicePort,
    sid,
    queryPort,
    queryUser,
    queryPass,
    botNickname,
    privilegeToken,
    webQueryUrl,
    apiKey,
    allowSelfSigned,
  } = req.body || {};

  const norm = normalizeHostAndPort(host ?? current?.host ?? '', Number(voicePort || current?.voicePort || 9987));
  const finalVoicePort = Number(voicePort || norm.parsedVoicePort || 9987);

  const finalQueryPass =
    queryPass && !String(queryPass).includes('••••') ? queryPass : current?.queryPass || '';
  const finalPrivilegeToken =
    privilegeToken && !String(privilegeToken).includes('••••')
      ? privilegeToken
      : current?.privilegeToken || '';
  const finalApiKey =
    apiKey && !String(apiKey).includes('••••') ? apiKey : current?.apiKey || '';

  if (current) {
    db.prepare(`
      UPDATE server_profiles SET
        name = ?, mode = ?, host = ?, voice_port = ?, sid = ?, query_port = ?,
        query_user = ?, query_pass_enc = ?, bot_nickname = ?, privilege_token_enc = ?,
        webquery_url = ?, api_key_enc = ?, allow_self_signed = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      name ?? current.name,
      mode ?? current.mode,
      norm.host,
      finalVoicePort,
      sid ?? current.sid,
      queryPort ?? current.queryPort,
      queryUser ?? current.queryUser,
      encryptSecret(finalQueryPass),
      botNickname ?? current.botNickname ?? 'Jacob',
      encryptSecret(finalPrivilegeToken),
      webQueryUrl ?? current.webQueryUrl,
      encryptSecret(finalApiKey),
      allowSelfSigned === false ? 0 : 1,
      current.id
    );
  }

  await teaSpeak.initialize().catch(() => {});
  res.json({ ok: true, status: teaSpeak.getStatus() });
});

router.post('/use-token', async (req, res) => {
  try {
    const { token } = req.body || {};
    if (!token) return res.status(400).json({ ok: false, error: 'Token is required' });
    const result = await teaSpeak.usePrivilegeToken(String(token).trim());
    res.json({ ok: result.ok, message: result.message, code: result.code });
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

router.post('/test-connection', async (req, res) => {
  const current = teaSpeak.getActiveProfile();
  const body = req.body || {};
  const result = await teaSpeak.testConnection({
    host: body.host ?? current?.host,
    voicePort: Number(body.voicePort ?? current?.voicePort ?? 9987),
    sid: body.sid ?? current?.sid ?? 1,
    queryPort: body.queryPort ?? current?.queryPort ?? 10101,
    queryUser: body.queryUser ?? current?.queryUser ?? 'serveradmin',
    queryPass:
      body.queryPass && !String(body.queryPass).includes('••••')
        ? body.queryPass
        : current?.queryPass,
    botNickname: body.botNickname ?? current?.botNickname ?? 'Jacob',
    privilegeToken:
      body.privilegeToken && !String(body.privilegeToken).includes('••••')
        ? body.privilegeToken
        : current?.privilegeToken,
    webQueryUrl: body.webQueryUrl ?? current?.webQueryUrl,
    apiKey:
      body.apiKey && !String(body.apiKey).includes('••••') ? body.apiKey : current?.apiKey,
    allowSelfSigned: body.allowSelfSigned ?? current?.allowSelfSigned ?? true,
  });
  res.json(result);
});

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


router.get('/yt-cookies', (_req, res) => {
  const cookieFile = path.join(path.dirname(config.dbPath), 'yt-cookies.txt');
  const exists = fs.existsSync(cookieFile);
  res.json({ configured: exists, size: exists ? fs.statSync(cookieFile).size : 0 });
});

router.post('/yt-cookies', (req, res) => {
  const { content = '' } = req.body || {};
  const cookieFile = path.join(path.dirname(config.dbPath), 'yt-cookies.txt');
  if (!String(content).trim()) {
    if (fs.existsSync(cookieFile)) fs.unlinkSync(cookieFile);
    return res.json({ ok: true, configured: false });
  }
  fs.writeFileSync(cookieFile, String(content), 'utf8');
  res.json({ ok: true, configured: true });
});

export default router;
