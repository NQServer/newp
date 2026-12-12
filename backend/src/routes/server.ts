import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { teaSpeak } from '../teaspeak/connector';

const router = Router();
router.use(requireAuth);

router.get('/status', (_req, res) => {
  res.json(teaSpeak.getStatus());
});

router.get('/info', async (_req, res) => {
  try {
    const info = await teaSpeak.getServerInfo();
    res.json({ connected: true, info });
  } catch (err: any) {
    res.json({ connected: false, error: err.message, info: null });
  }
});

router.get('/channels', async (_req, res) => {
  try {
    const channels = await teaSpeak.getChannelList();
    res.json({ channels });
  } catch (err: any) {
    res.status(502).json({ error: err.message, channels: [] });
  }
});

router.get('/clients', async (_req, res) => {
  try {
    const clients = await teaSpeak.getClientList();
    res.json({ clients });
  } catch (err: any) {
    res.status(502).json({ error: err.message, clients: [] });
  }
});

router.patch('/channels/:cid', async (req, res) => {
  try {
    const ok = await teaSpeak.editChannel(req.params.cid, req.body || {});
    res.json({ ok });
  } catch (err: any) {
    res.status(502).json({ error: err.message });
  }
});

router.post('/clients/:clid/move', async (req, res) => {
  try {
    const { cid } = req.body;
    const ok = await teaSpeak.moveClient(req.params.clid, cid);
    res.json({ ok });
  } catch (err: any) {
    res.status(502).json({ error: err.message });
  }
});

router.post('/clients/:clid/kick', async (req, res) => {
  try {
    const { reasonid = 5, reasonmsg = 'Kicked by TeaManager' } = req.body || {};
    const ok = await teaSpeak.kickClient(req.params.clid, reasonid, reasonmsg);
    res.json({ ok });
  } catch (err: any) {
    res.status(502).json({ error: err.message });
  }
});

router.post('/clients/:clid/poke', async (req, res) => {
  try {
    const { msg } = req.body || {};
    const ok = await teaSpeak.pokeClient(req.params.clid, msg || 'Hello from TeaManager');
    res.json({ ok });
  } catch (err: any) {
    res.status(502).json({ error: err.message });
  }
});

export default router;
