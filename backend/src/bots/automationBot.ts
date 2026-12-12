import { teaSpeak } from '../teaspeak/connector';

export interface AutomationBotConfig {
  welcomeEnabled: boolean;
  welcomeMode: 'message' | 'poke';
  welcomeMessage: string; // e.g. "خوش آمدید {nickname}! به سرور ما خوش آمدید."
  afkMoverEnabled: boolean;
  afkChannelId: string;
  afkMaxIdleMinutes: number;
  ignoreGroupIds: string[];
}

export async function handleAutomationJoin(
  cfg: AutomationBotConfig,
  client: { clid?: string; client_nickname?: string; client_type?: string }
): Promise<void> {
  if (!cfg.welcomeEnabled || !client.clid || client.client_type !== '0') return;
  const msg = (cfg.welcomeMessage || 'Welcome {nickname}!').replace(
    /\{nickname\}/g,
    client.client_nickname || 'User'
  );
  if (cfg.welcomeMode === 'poke') {
    await teaSpeak.pokeClient(client.clid, msg).catch(() => {});
  } else {
    await teaSpeak.sendTextMessage(1, client.clid, msg).catch(() => {});
  }
}

export async function runAutomationTick(cfg: AutomationBotConfig): Promise<string> {
  if (!cfg.afkMoverEnabled || !cfg.afkChannelId) {
    return 'AFK Mover disabled';
  }

  const maxIdleMs = Math.max(1, cfg.afkMaxIdleMinutes || 15) * 60 * 1000;
  const ignoreGroups = new Set((cfg.ignoreGroupIds || []).map((g) => g.trim()).filter(Boolean));
  const clients = await teaSpeak.getClientList();

  let moved = 0;
  for (const c of clients) {
    if (c.client_type !== '0') continue;
    if (String(c.cid) === String(cfg.afkChannelId)) continue;
    const idleMs = parseInt(c.client_idle_time || '0', 10);
    if (idleMs < maxIdleMs) continue;

    const groups = (c.client_servergroups || '').split(',').map((g) => g.trim());
    if (groups.some((g) => ignoreGroups.has(g))) continue;

    const ok = await teaSpeak.moveClient(c.clid, cfg.afkChannelId).catch(() => false);
    if (ok) moved++;
  }

  return moved > 0 ? `Moved ${moved} AFK client(s)` : 'No AFK clients to move';
}
