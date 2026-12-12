import { teaSpeak } from '../teaspeak/connector';
import { controlMusicBot, playTrackOnTeaSpeak, MusicBotConfig } from './musicBot';
import { db } from '../db/database';

export interface AutomationBotConfig {
  flowType?: 'welcome' | 'support_poke' | 'afk_mover' | 'combined';

  // Welcome + Welcome Music
  welcomeEnabled: boolean;
  welcomeMode: 'message' | 'poke' | 'both';
  welcomeMessage: string;
  welcomeChannelId?: string;
  welcomeMusicEnabled?: boolean;
  welcomeMusicBotId?: string;
  welcomeAudioSource?: 'playlist' | 'radio' | 'upload';
  welcomePlaylistId?: string;
  welcomeRadioUrl?: string;
  welcomeAudioUrl?: string;
  welcomeEmptyPauseSec?: number;
  welcomeAutoResume?: boolean;

  // Support Channel Staff Poke
  supportPokeEnabled?: boolean;
  supportChannelIds?: string[];
  staffGroupIds?: string[];
  pokeMessage?: string;
  pokeNotifyMode?: 'poke' | 'message' | 'both';
  pokeCooldownSec?: number;
  skipIfStaffInChannel?: boolean;

  // AFK Mover
  afkMoverEnabled: boolean;
  afkChannelId: string;
  afkMaxIdleMinutes: number;
  ignoreGroupIds: string[];
  intervalSec?: number;
}

const pokeCooldowns = new Map<string, number>();

export async function handleAutomationJoin(
  cfg: AutomationBotConfig,
  client: { clid?: string; ctid?: string; client_nickname?: string; client_type?: string }
): Promise<void> {
  if (!cfg.welcomeEnabled || !client.clid || client.client_type === '1') return;

  if (cfg.welcomeChannelId && client.ctid && String(client.ctid) !== String(cfg.welcomeChannelId)) {
    return;
  }

  const msg = (cfg.welcomeMessage || 'خوش آمدید {nickname}!').replace(
    /\{nickname\}/g,
    client.client_nickname || 'User'
  );

  if (cfg.welcomeMode === 'poke' || cfg.welcomeMode === 'both') {
    await teaSpeak.pokeClient(client.clid, msg).catch(() => {});
  }
  if (cfg.welcomeMode === 'message' || cfg.welcomeMode === 'both') {
    await teaSpeak.sendTextMessage(1, client.clid, msg).catch(() => {});
  }

  // Trigger Welcome Music if configured
  if (cfg.welcomeMusicEnabled && cfg.welcomeMusicBotId) {
    const botRow = db.prepare('SELECT * FROM bots WHERE id = ?').get(cfg.welcomeMusicBotId) as any;
    if (botRow) {
      const mCfg = JSON.parse(botRow.config_json || '{}') as MusicBotConfig;
      if (cfg.welcomeAudioSource === 'radio' && cfg.welcomeRadioUrl) {
        await playTrackOnTeaSpeak(botRow.id, mCfg, {
          id: 'welcome_radio',
          title: 'Welcome Radio',
          artist: '',
          url: cfg.welcomeRadioUrl,
          source_type: 'radio',
        }).catch(() => {});
      } else if (cfg.welcomeAudioSource === 'upload' && cfg.welcomeAudioUrl) {
        await playTrackOnTeaSpeak(botRow.id, mCfg, {
          id: 'welcome_audio',
          title: 'Welcome Audio',
          artist: '',
          url: cfg.welcomeAudioUrl,
          source_type: 'direct',
        }).catch(() => {});
      } else {
        await controlMusicBot(botRow.id, mCfg, 'play', {
          playlistId: cfg.welcomePlaylistId || mCfg.autoDjPlaylistId,
        }).catch(() => {});
      }
    }
  }
}

export async function handleSupportChannelEnter(
  cfg: AutomationBotConfig,
  event: { clid?: string; ctid?: string; client_nickname?: string; client_type?: string }
): Promise<string | null> {
  if (!cfg.supportPokeEnabled || !event.clid || !event.ctid) return null;
  if (event.client_type === '1' || event.client_type === '2') return null;

  const watchIds = new Set((cfg.supportChannelIds || []).map((id) => String(id).trim()).filter(Boolean));
  if (watchIds.size === 0 || !watchIds.has(String(event.ctid))) return null;

  const cooldownMs = Math.max(5, cfg.pokeCooldownSec || 30) * 1000;
  const now = Date.now();
  const lastPoke = pokeCooldowns.get(String(event.clid)) || 0;
  if (now - lastPoke < cooldownMs) return null;

  const [clients, channels] = await Promise.all([
    teaSpeak.getClientList(),
    teaSpeak.getChannelList().catch(() => []),
  ]);

  const staffGroups = new Set((cfg.staffGroupIds || []).map((g) => String(g).trim()).filter(Boolean));
  if (staffGroups.size === 0) return null;

  const joiningClient = clients.find((c) => String(c.clid) === String(event.clid));
  const joiningGroups = (joiningClient?.client_servergroups || '').split(',').map((g) => g.trim());
  // Do not poke if the person entering is staff themselves
  if (joiningGroups.some((g) => staffGroups.has(g))) return null;

  const onlineStaff = clients.filter((c) => {
    if (c.client_type !== '0') return false;
    const groups = (c.client_servergroups || '').split(',').map((g) => g.trim());
    return groups.some((g) => staffGroups.has(g));
  });

  if (cfg.skipIfStaffInChannel) {
    const staffInSameCh = onlineStaff.some((s) => String(s.cid) === String(event.ctid));
    if (staffInSameCh) return null;
  }

  const chName = channels.find((ch) => String(ch.cid) === String(event.ctid))?.channel_name || `#${event.ctid}`;
  const nick = event.client_nickname || joiningClient?.client_nickname || 'User';

  const msg = (cfg.pokeMessage || '🔔 کاربر {nickname} در چنل {channel} منتظر پشتیبانی است!')
    .replace(/\{nickname\}/g, nick)
    .replace(/\{channel\}/g, chName);

  for (const staff of onlineStaff) {
    if (cfg.pokeNotifyMode === 'message' || cfg.pokeNotifyMode === 'both') {
      await teaSpeak.sendTextMessage(1, staff.clid, msg).catch(() => {});
    }
    if (!cfg.pokeNotifyMode || cfg.pokeNotifyMode === 'poke' || cfg.pokeNotifyMode === 'both') {
      await teaSpeak.pokeClient(staff.clid, msg).catch(() => {});
    }
  }

  pokeCooldowns.set(String(event.clid), now);
  return `Notified ${onlineStaff.length} staff for ${nick} in ${chName}`;
}

export async function runAutomationTick(cfg: AutomationBotConfig): Promise<string> {
  if (!cfg.afkMoverEnabled || !cfg.afkChannelId) {
    return 'Flow active (event-driven)';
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
