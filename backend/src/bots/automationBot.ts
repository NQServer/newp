import { teaSpeak } from '../teaspeak/connector';
import { voiceClientManager } from '../teaspeak/voiceClientManager';
import { controlMusicBot, playTrackOnTeaSpeak, getPlaylistTracks, MusicBotConfig } from './musicBot';
import { db } from '../db/database';

export interface AutomationBotConfig {
  flowType?: 'welcome' | 'support_poke' | 'afk_mover' | 'temp_channel' | 'combined';

  // Welcome + Physical Welcome Bot + Welcome Music
  welcomeEnabled: boolean;
  welcomeMode: 'message' | 'poke' | 'both';
  welcomeMessage: string;
  welcomeChannelId?: string;
  welcomeBotNickname?: string;
  welcomeBotId?: string;
  welcomeBotClientId?: string;
  welcomeBotConnected?: boolean;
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

  // Temporary Channel Creator
  tempChannelEnabled?: boolean;
  tempTriggerChannelId?: string;
  tempNameTemplate?: string;
  tempPasswordLength?: number;
  tempPasswordMode?: 'numeric' | 'alphanumeric';
  tempAdminGroupId?: string;
  tempMaxClients?: number;
  tempEmptyDeleteMinutes?: number;
  tempPmTemplate?: string;

  intervalSec?: number;
}

const pokeCooldowns = new Map<string, number>();
const tempCreationLocks = new Map<string, number>();
const welcomeMusicState = new Map<string, { playing: boolean; paused: boolean; emptySinceMs: number | null }>();

function generatePassword(length = 6, mode: 'numeric' | 'alphanumeric' = 'numeric'): string {
  const chars =
    mode === 'alphanumeric'
      ? 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
      : '0123456789';
  let out = '';
  for (let i = 0; i < Math.max(4, Math.min(20, length)); i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

export async function handleAutomationJoin(
  botId: string,
  cfg: AutomationBotConfig,
  client: { clid?: string; ctid?: string; client_nickname?: string; client_type?: string }
): Promise<string | null> {
  if (!cfg.welcomeEnabled || !client.clid || client.client_type === '1' || client.client_type === '2') {
    return null;
  }

  if (cfg.welcomeChannelId && client.ctid && String(client.ctid) !== String(cfg.welcomeChannelId)) {
    return null;
  }

  const nick = client.client_nickname || 'User';
  const msg = (cfg.welcomeMessage || 'خوش آمدید {nickname}!').replace(/\{nickname\}/g, nick);

  if (cfg.welcomeMode === 'poke' || cfg.welcomeMode === 'both') {
    await teaSpeak.pokeClient(client.clid, msg).catch(() => {});
  }
  if (cfg.welcomeMode === 'message' || cfg.welcomeMode === 'both') {
    await teaSpeak.sendTextMessage(1, client.clid, msg).catch(() => {});
  }

  // Trigger Welcome Music if configured
  if (cfg.welcomeMusicEnabled) {
    if (voiceClientManager.isConnected(botId)) {
      // Play directly on the physical normal-client Welcome Bot
      let audioUrl = '';
      if (cfg.welcomeAudioSource === 'radio' && cfg.welcomeRadioUrl) {
        audioUrl = cfg.welcomeRadioUrl;
      } else if (cfg.welcomeAudioSource === 'upload' && cfg.welcomeAudioUrl) {
        audioUrl = cfg.welcomeAudioUrl;
      } else {
        const tracks = getPlaylistTracks(cfg.welcomePlaylistId || 'pl_autodj_default');
        if (tracks.length > 0) {
          audioUrl = tracks[0].url;
        }
      }
      if (audioUrl) {
        await voiceClientManager
          .playUrl({ botId, url: audioUrl, volume: 55, quality: 'high' })
          .catch(() => {});
        welcomeMusicState.set(botId, { playing: true, paused: false, emptySinceMs: null });
      }
    } else if (cfg.welcomeMusicBotId) {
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

  return `Welcomed ${nick}`;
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

export async function handleTempChannelEnter(
  botId: string,
  cfg: AutomationBotConfig,
  event: { clid?: string; ctid?: string; client_nickname?: string; client_type?: string }
): Promise<string | null> {
  if (!cfg.tempChannelEnabled || !cfg.tempTriggerChannelId || !event.clid || !event.ctid) return null;
  if (event.client_type === '1' || event.client_type === '2') return null;
  if (String(event.ctid) !== String(cfg.tempTriggerChannelId)) return null;

  const now = Date.now();
  const lastLock = tempCreationLocks.get(String(event.clid)) || 0;
  if (now - lastLock < 5000) return null;
  tempCreationLocks.set(String(event.clid), now);

  const info = await teaSpeak.getClientInfo(event.clid).catch(() => null);
  const nick = info?.client_nickname || event.client_nickname || `User_${event.clid}`;
  const cldbid = info?.client_database_id || '';

  const password = generatePassword(cfg.tempPasswordLength || 6, cfg.tempPasswordMode || 'numeric');
  const chName = (cfg.tempNameTemplate || '🔒 {username}')
    .replace(/\{username\}/g, nick)
    .slice(0, 40);

  const createProps: Record<string, string | number> = {
    channel_name: chName,
    cpid: cfg.tempTriggerChannelId,
    channel_password: password,
    channel_flag_permanent: 1,
  };
  if (typeof cfg.tempMaxClients === 'number' && cfg.tempMaxClients > 0) {
    createProps.channel_maxclients = cfg.tempMaxClients;
  }

  const createRes = await teaSpeak.createChannel(createProps);
  if (!createRes.ok || !createRes.data?.[0]?.cid) {
    throw new Error(`channelcreate failed: ${createRes.message} (${createRes.code})`);
  }
  const newCid = String(createRes.data[0].cid);

  // Move user into their new sub-channel
  await teaSpeak.moveClient(event.clid, newCid).catch(() => {});

  // Grant Channel Admin in that sub-channel
  if (cldbid) {
    await teaSpeak
      .setClientChannelGroup(cfg.tempAdminGroupId || '5', newCid, cldbid)
      .catch(() => {});
  }

  // Persist temp channel for auto-delete watchdog
  db.prepare(
    'INSERT OR REPLACE INTO temp_channels (cid, bot_id, owner_cldbid, owner_name, channel_name, empty_since_ms) VALUES (?, ?, ?, ?, ?, NULL)'
  ).run(newCid, botId, cldbid, nick, chName);

  const emptyMinutes = Math.max(1, Number(cfg.tempEmptyDeleteMinutes) || 10);
  const defaultPm =
    `Channel Created: {channel} | Password: {password} | ` +
    `You have been granted Channel Admin. ` +
    `Rules: Empty channels are automatically deleted after {minutes} minute(s).`;

  const pmMsg = (cfg.tempPmTemplate || defaultPm)
    .replace(/\{username\}/g, nick)
    .replace(/\{channel\}/g, chName)
    .replace(/\{password\}/g, password)
    .replace(/\{minutes\}/g, String(emptyMinutes));

  // Wait briefly after clientmove so TeaSpeak delivers the PM reliably
  await new Promise((r) => setTimeout(r, 600));
  // Prefer sending from a connected real Voice Client (never blocked by "Ignore ServerQuery")
  let pmOk = await voiceClientManager.sendPrivateMessageFromAnyBot(event.clid, pmMsg).catch(() => false);
  let via = pmOk ? 'bot_pm' : '';
  if (!pmOk) {
    pmOk = await teaSpeak.sendTextMessage(1, event.clid, pmMsg, true).catch(() => false);
    if (pmOk) via = 'sq_pm';
  }
  if (!pmOk) {
    await new Promise((r) => setTimeout(r, 400));
    pmOk = await teaSpeak.sendTextMessage(1, event.clid, pmMsg, false).catch(() => false);
    if (pmOk) via = 'wq_pm_retry';
  }
  if (!pmOk) {
    // TeaSpeak rejects pokes longer than 100 characters
    const pokeText = `Channel: ${chName} | Pass: ${password}`.slice(0, 100);
    const pokeOk = await teaSpeak.pokeClient(event.clid, pokeText, true).catch(() => false);
    via = pokeOk ? 'poked' : 'failed';
  }

  return `Created temp sub-channel "${chName}" (#${newCid}) for ${nick} (pwd: ${password}, delivery=${via})`;
}

async function cleanupTempChannels(botId: string, cfg: AutomationBotConfig): Promise<string | null> {
  if (!cfg.tempChannelEnabled) return null;
  const rows = db.prepare('SELECT * FROM temp_channels WHERE bot_id = ?').all(botId) as any[];
  if (rows.length === 0) return null;

  const [channels, clients] = await Promise.all([
    teaSpeak.getChannelList(),
    teaSpeak.getClientList(),
  ]);
  const chSet = new Set(channels.map((c) => String(c.cid)));
  const emptyLimitMs = Math.max(1, Number(cfg.tempEmptyDeleteMinutes) || 10) * 60 * 1000;
  const now = Date.now();
  let deleted = 0;
  const errors: string[] = [];

  for (const row of rows) {
    if (!chSet.has(String(row.cid))) {
      db.prepare('DELETE FROM temp_channels WHERE cid = ?').run(row.cid);
      continue;
    }

    const occupants = clients.filter(
      (c) => String(c.cid) === String(row.cid) && String(c.client_type ?? '0') === '0'
    );

    if (occupants.length > 0) {
      if (row.empty_since_ms !== null && row.empty_since_ms !== undefined) {
        db.prepare('UPDATE temp_channels SET empty_since_ms = NULL WHERE cid = ?').run(row.cid);
      }
    } else {
      if (row.empty_since_ms === null || row.empty_since_ms === undefined) {
        db.prepare('UPDATE temp_channels SET empty_since_ms = ? WHERE cid = ?').run(now, row.cid);
      } else if (now - Number(row.empty_since_ms) >= emptyLimitMs) {
        const res: any = await teaSpeak.deleteChannel(row.cid, true).catch((e) => ({ ok: false, message: e?.message }));
        if (res?.ok) {
          db.prepare('DELETE FROM temp_channels WHERE cid = ?').run(row.cid);
          deleted++;
        } else {
          // Retry with force=0 in case server rejects force=1
          const res2: any = await teaSpeak.deleteChannel(row.cid, false).catch((e) => ({ ok: false, message: e?.message }));
          if (res2?.ok) {
            db.prepare('DELETE FROM temp_channels WHERE cid = ?').run(row.cid);
            deleted++;
          } else {
            errors.push(`#${row.cid}: ${res2?.message || res?.message || 'delete failed'}`);
          }
        }
      }
    }
  }

  const parts: string[] = [];
  if (deleted > 0) parts.push(`Auto-deleted ${deleted} empty temp channel(s)`);
  if (errors.length > 0) parts.push(`Temp delete failed (${errors.join('; ')})`);
  return parts.length > 0 ? parts.join(' | ') : null;
}

export async function runAutomationTick(botId: string, cfg: AutomationBotConfig): Promise<string> {
  const notes: string[] = [];

  // 1. Welcome physical bot empty-channel pause/resume
  if (cfg.welcomeEnabled && cfg.welcomeMusicEnabled && voiceClientManager.isConnected(botId) && cfg.welcomeChannelId) {
    const wState = welcomeMusicState.get(botId);
    if (wState) {
      const clients = await teaSpeak.getClientList().catch(() => []);
      const listeners = clients.filter(
        (c) => String(c.cid) === String(cfg.welcomeChannelId) && c.client_type === '0'
      ).length;
      const pauseDelayMs = Math.max(3, cfg.welcomeEmptyPauseSec ?? 10) * 1000;

      if (listeners === 0 && wState.playing && !wState.paused) {
        if (wState.emptySinceMs === null) {
          wState.emptySinceMs = Date.now();
        } else if (Date.now() - wState.emptySinceMs >= pauseDelayMs) {
          voiceClientManager.pauseAudio(botId);
          wState.paused = true;
          notes.push('Paused welcome music (channel empty)');
        }
      } else if (listeners > 0) {
        wState.emptySinceMs = null;
        if (wState.paused && cfg.welcomeAutoResume !== false) {
          voiceClientManager.resumeAudio(botId);
          wState.paused = false;
          notes.push('Resumed welcome music (listener joined)');
        }
      }
    }
  }

  // 2. Temp Channel cleanup watchdog
  if (cfg.tempChannelEnabled) {
    const tempSummary = await cleanupTempChannels(botId, cfg);
    if (tempSummary) notes.push(tempSummary);
  }

  // 3. AFK Mover
  if (cfg.afkMoverEnabled && cfg.afkChannelId) {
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
    if (moved > 0) notes.push(`Moved ${moved} AFK client(s)`);
  }

  return notes.length > 0 ? notes.join(' | ') : 'Flow active (event-driven)';
}
