import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { teaSpeak } from '../teaspeak/connector';
import { voiceClientManager } from '../teaspeak/voiceClientManager';
import { controlMusicBot, connectMusicBotClient, playTrackOnTeaSpeak, getPlaylistTracks, MusicBotConfig } from './musicBot';
import { db, audioDir } from '../db/database';

export interface AutomationBotConfig {
  flowType?: 'welcome' | 'support_poke' | 'afk_mover' | 'temp_channel' | 'temp_music_bot' | 'combined';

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

  // Temporary Personal Music Bot Creator (Private Chat Wizard)
  tempMusicBotEnabled?: boolean;
  tempMusicTriggerChannelId?: string;
  tempMusicMaxMinutes?: number;
  musicBotGroupId?: string;
  panelBaseUrl?: string;

  intervalSec?: number;
}

const pokeCooldowns = new Map<string, number>();
const tempCreationLocks = new Map<string, number>();
const welcomeMusicState = new Map<string, { playing: boolean; paused: boolean; emptySinceMs: number | null }>();
const tempMusicWizard = new Map<
  string,
  {
    flowId: string;
    step: 'duration' | 'name';
    ownerClid: string;
    ownerCldbid: string;
    ownerUid: string;
    ownerName: string;
    maxMinutes: number;
    musicBotGroupId?: string;
    durationMinutes?: number;
    channelId: string;
    panelBaseUrl?: string;
    startedAtMs: number;
  }
>();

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
    `[COLOR=#22c55e][B]✅ چنل موقت شما ساخته شد![/B][/COLOR] ` +
    `نام چنل: [B]{channel}[/B] | پسورد: [COLOR=#38bdf8][B]{password}[/B][/COLOR] | ` +
    `دسترسی Channel Admin داده شد. در صورت خالی ماندن به مدت {minutes} دقیقه حذف می‌شود.`;

  const pmMsg = (cfg.tempPmTemplate || defaultPm)
    .replace(/\{username\}/g, nick)
    .replace(/\{channel\}/g, chName)
    .replace(/\{password\}/g, password)
    .replace(/\{minutes\}/g, String(emptyMinutes))
    .replace(/\r\n/g, '\n')
    .trim();

  // Use the exact same ServerQuery private message method as the temp music bot wizard
  const pmRes = await sendQueryPrivateMessage(String(event.clid), String(cldbid), pmMsg);
  const extra = pmRes.error ? `, error=${pmRes.error}` : '';
  return `Created temp sub-channel "${chName}" (#${newCid}) for ${nick} (pwd: ${password}, delivery=${pmRes.via}${extra})`;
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

  // 4. Temp Personal Music Bot expiry cleanup
  const expiredNote = await cleanupExpiredTempMusicBots(botId);
  if (expiredNote) notes.push(expiredNote);

  return notes.length > 0 ? notes.join(' | ') : 'Flow active (event-driven)';
}

const recentWizardMsgs = new Map<string, number>();

async function sendQueryPrivateMessage(
  targetClid: string,
  targetCldbid: string,
  message: string
): Promise<{ ok: boolean; via: string; error?: string }> {
  const cleanMsg = String(message || '').replace(/\r\n/g, '\n').trim();
  const singleLine = cleanMsg.replace(/\n+/g, ' | ');
  const errors: string[] = [];

  // Always resolve the live online clid via ServerQuery (docs require active clid, never cldbid)
  let tid = Number(targetClid);
  if (!tid || Number.isNaN(tid)) {
    const clients = await teaSpeak.getClientList().catch(() => []);
    const found = clients.find((c) => targetCldbid && String(c.client_database_id) === String(targetCldbid));
    if (found?.clid) tid = Number(found.clid);
  }
  if (!tid || Number.isNaN(tid)) {
    return { ok: false, via: 'failed', error: 'invalid_clid' };
  }

  const attempt = async (preferSq: boolean, text: string, label: string) => {
    try {
      const res = await teaSpeak.runCommand(
        'sendtextmessage',
        { targetmode: 1, target: tid, msg: text },
        preferSq
      );
      if (res.ok) return label;
      errors.push(`${label}:${res.code}:${res.message}`);
      return '';
    } catch (e: any) {
      errors.push(`${label}:${e?.message || 'err'}`);
      return '';
    }
  };

  let via = await attempt(true, cleanMsg, 'sq_pm');
  if (!via && singleLine !== cleanMsg) {
    via = await attempt(true, singleLine, 'sq_pm_1l');
  }
  if (!via) {
    // Re-query clid by cldbid in case the user reconnected or moved during channel creation
    if (targetCldbid) {
      const clients = await teaSpeak.getClientList().catch(() => []);
      const found = clients.find((c) => String(c.client_database_id) === String(targetCldbid));
      if (found?.clid && Number(found.clid) !== tid) {
        tid = Number(found.clid);
        via = await attempt(true, singleLine, 'sq_pm_reclid');
      }
    }
  }
  if (!via) {
    via = await attempt(false, singleLine, 'wq_pm');
  }

  return via
    ? { ok: true, via }
    : { ok: false, via: 'failed', error: errors.join('|') };
}

async function sendWizardPm(targetClid: string, message: string, _preferBotId?: string): Promise<boolean> {
  const res = await sendQueryPrivateMessage(targetClid, '', message);
  return res.ok;
}

export async function handleTempMusicBotEnter(
  flowId: string,
  cfg: AutomationBotConfig,
  event: { clid?: string; ctid?: string; client_nickname?: string; client_type?: string }
): Promise<string | null> {
  if (!cfg.tempMusicBotEnabled || !cfg.tempMusicTriggerChannelId || !event.clid || !event.ctid) return null;
  if (String(event.client_type ?? '0') !== '0') return null;
  if (String(event.ctid) !== String(cfg.tempMusicTriggerChannelId)) return null;

  const existing = tempMusicWizard.get(String(event.clid));
  if (existing && Date.now() - existing.startedAtMs < 15000) return null;

  const info = await teaSpeak.getClientInfo(event.clid).catch(() => null);
  let nick = info?.client_nickname || event.client_nickname || `User_${event.clid}`;
  let ownerUid = String(info?.client_unique_identifier || info?.uid || info?.client_unique_id || '').trim();
  let ownerCldbid = String(info?.client_database_id || '').trim();
  if (!ownerUid || !ownerCldbid) {
    const clients = await teaSpeak.getClientList().catch(() => []);
    const matched = clients.find((c) => String(c.clid) === String(event.clid));
    if (matched) {
      if (!nick) nick = matched.client_nickname || nick;
      if (!ownerUid) ownerUid = String(matched.client_unique_identifier || '').trim();
      if (!ownerCldbid) ownerCldbid = String(matched.client_database_id || '').trim();
    }
  }
  const maxMinutes = Math.max(1, Math.min(60, Number(cfg.tempMusicMaxMinutes) || 60));

  // Prevent creating duplicate active temp bots for the same owner
  if (ownerUid) {
    const active = db
      .prepare('SELECT bot_id, expires_at_ms FROM temp_music_bots WHERE owner_uid = ? AND expires_at_ms > ? LIMIT 1')
      .get(ownerUid, Date.now()) as { bot_id: string; expires_at_ms: number } | undefined;
    if (active) {
      const rem = Math.max(1, Math.ceil((active.expires_at_ms - Date.now()) / 60000));
      await sendWizardPm(
        event.clid,
        `[COLOR=#f59e0b][B]⚠️ شما همین الان یک بات موزیک شخصی فعال دارید[/B][/COLOR] (زمان باقی‌مانده: [B]${rem} دقیقه[/B]).`,
        flowId
      );
      return null;
    }
  }

  tempMusicWizard.set(String(event.clid), {
    flowId,
    step: 'duration',
    ownerClid: String(event.clid),
    ownerCldbid,
    ownerUid,
    ownerName: nick,
    maxMinutes,
    musicBotGroupId: cfg.musicBotGroupId,
    channelId: String(cfg.tempMusicTriggerChannelId),
    panelBaseUrl: cfg.panelBaseUrl,
    startedAtMs: Date.now(),
  });

  await new Promise((r) => setTimeout(r, 700));
  await sendWizardPm(
    event.clid,
    `[COLOR=#38bdf8][B]🎵 سلام ${nick}![/B][/COLOR] برای ساخت بات موزیک شخصی، لطفاً [B]مدت زمان نیاز[/B] خود را به دقیقه ارسال کنید (عدد بین [B]1[/B] تا [B]${maxMinutes}[/B] دقیقه — حداکثر ۶۰ دقیقه).`,
    flowId
  );
  return `Started temp music bot wizard for ${nick}`;
}

export async function handleTempMusicBotPrivateMessage(
  invokerId: string,
  _invokerName: string,
  message: string
): Promise<boolean> {
  const session = tempMusicWizard.get(String(invokerId));
  if (!session) return false;

  if (Date.now() - session.startedAtMs > 5 * 60 * 1000) {
    tempMusicWizard.delete(String(invokerId));
    return false;
  }

  const text = String(message || '').trim();
  if (!text) return false;

  // Deduplicate simultaneous UDP voice client + ServerQuery deliveries
  const now = Date.now();
  const dedupKey = `${invokerId}:${session.step}:${text}`;
  const lastAt = recentWizardMsgs.get(dedupKey) || 0;
  if (now - lastAt < 2000) return true;
  recentWizardMsgs.set(dedupKey, now);
  if (recentWizardMsgs.size > 200) {
    for (const [k, t] of recentWizardMsgs.entries()) {
      if (now - t > 10000) recentWizardMsgs.delete(k);
    }
  }

  if (session.step === 'duration') {
    const minutes = parseInt(text.replace(/[^\d]/g, ''), 10);
    if (Number.isNaN(minutes) || minutes < 1) {
      await sendWizardPm(
        invokerId,
        `[COLOR=#ef4444][B]❌ عدد نامعتبر است.[/B][/COLOR] لطفاً مدت زمان را بین [B]1[/B] تا [B]${session.maxMinutes}[/B] دقیقه بفرستید.`,
        session.flowId
      );
      return true;
    }
    if (minutes > session.maxMinutes || minutes > 60) {
      await sendWizardPm(
        invokerId,
        `[COLOR=#ef4444][B]⛔ حداکثر زمان مجاز ${Math.min(60, session.maxMinutes)} دقیقه است.[/B][/COLOR] لطفاً عددی کوچک‌تر یا مساوی [B]${Math.min(60, session.maxMinutes)}[/B] وارد کنید.`,
        session.flowId
      );
      return true;
    }
    session.durationMinutes = minutes;
    session.step = 'name';
    session.startedAtMs = Date.now();
    await sendWizardPm(
      invokerId,
      `[COLOR=#22c55e][B]✅ مدت زمان ${minutes} دقیقه ثبت شد.[/B][/COLOR]\nحالا [B]نام دلخواه[/B] برای بات موزیک خود را ارسال کنید (حداکثر ۲۵ کاراکتر):`,
      session.flowId
    );
    return true;
  }

  // Step 2: bot name -> create temp personal music bot
  tempMusicWizard.delete(String(invokerId));
  const botName = text.slice(0, 25) || `${session.ownerName} Music`.slice(0, 25);
  const botId = `tbot_${uuidv4().slice(0, 8)}`;
  const slug = `temp-${botId.slice(-6)}`;
  const panelPassword = generatePassword(6, 'alphanumeric');
  const durationMin = Math.min(60, Math.max(1, session.durationMinutes || 30));
  const expiresAtMs = Date.now() + durationMin * 60 * 1000;

  // Always spawn newly created temp bots in the configured station channel
  const stationChannelId = String(session.channelId || '1');
  const ownerAdmins = Array.from(new Set([session.ownerUid, session.ownerCldbid].filter(Boolean)));

  const mCfg: MusicBotConfig = {
    channelId: stationChannelId,
    nickname: botName,
    idleNickname: botName,
    playingNameTemplate: '🎵 {name} | {track}',
    description: `Temp Personal Bot (${session.ownerName})`,
    volume: 50,
    maxVolume: 100,
    audioQuality: 'high',
    eqPreset: 'flat',
    loudnorm: true,
    mode: 'voice',
    autoReconnect: true,
    reconnectDelaySec: 15,
    resolveWithYtDlp: true,
    autoDjEnabled: false,
    autoDjPlaylistId: '',
    autoPauseWhenEmpty: false,
    autoResumeOnJoin: false,
    chatCommandsEnabled: true,
    commandPrefix: '!',
    adminUids: ownerAdmins,
    musicBotGroupId: session.musicBotGroupId || '',
    shuffle: false,
    repeat: 'all',
    intervalSec: 10,
    shouldBeConnected: true,
    userPanelEnabled: true,
    userPanelSlug: slug,
    userPanelPassword: panelPassword,
  };

  db.prepare(
    'INSERT INTO bots (id, name, type, enabled, status, config_json) VALUES (?, ?, ?, 1, ?, ?)'
  ).run(botId, botName, 'music', 'running', JSON.stringify(mCfg));

  db.prepare(
    'INSERT INTO temp_music_bots (bot_id, flow_id, owner_cldbid, owner_uid, owner_name, role_sgid, expires_at_ms) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(botId, session.flowId, session.ownerCldbid, session.ownerUid, session.ownerName, '', expiresAtMs);

  const logTemp = (level: 'info' | 'warn' | 'error', text: string) => {
    db.prepare('INSERT INTO bot_logs (bot_id, level, message) VALUES (?, ?, ?)').run(
      botId,
      level,
      `[${botName}] ${text}`
    );
  };
  logTemp('info', `Owner saved via ServerQuery: uid=${session.ownerUid || 'empty'}, cldbid=${session.ownerCldbid || 'empty'}, station=#${stationChannelId}`);

  try {
    const conn = await connectMusicBotClient(botId, mCfg, logTemp);
    db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(
      JSON.stringify({ ...mCfg, teaspeakClientId: conn.clid, identityString: conn.identityString }),
      botId
    );
  } catch (err: any) {
    logTemp('error', `Connect failed: ${err?.message || err}`);
    db.prepare('UPDATE bots SET last_error = ? WHERE id = ?').run(err?.message || 'Connect failed', botId);
  }

  const base = (session.panelBaseUrl || process.env.PUBLIC_URL || '').replace(/\/$/, '');
  const panelUrl = base ? `${base}/player/${encodeURIComponent(slug)}` : `/player/${encodeURIComponent(slug)}`;
  await sendWizardPm(
    invokerId,
    `[COLOR=#22c55e][B]✅ بات موزیک شخصی شما ساخته شد![/B][/COLOR]\n` +
      `🤖 نام بات: [B]${botName}[/B]\n` +
      `⏱ مدت اعتبار: [B]${durationMin} دقیقه[/B]\n` +
      `🔗 لینک پنل اختصاصی: [URL]${panelUrl}[/URL]\n` +
      `🔑 رمز پنل: [B]${panelPassword}[/B]\n` +
      `📍 به هر چنلی که می‌خواهید بروید و دستور [COLOR=#38bdf8][B]!come[/B][/COLOR] را برای بات خودتان بفرستید تا بلافاصله به آن چنل بیاید!`,
    session.flowId
  );
  return true;
}

export async function cleanupExpiredTempMusicBots(flowId?: string): Promise<string | null> {
  const now = Date.now();
  const rows = flowId
    ? (db
        .prepare('SELECT * FROM temp_music_bots WHERE flow_id = ? AND expires_at_ms <= ?')
        .all(flowId, now) as any[])
    : (db.prepare('SELECT * FROM temp_music_bots WHERE expires_at_ms <= ?').all(now) as any[]);

  if (rows.length === 0) return null;

  let removed = 0;
  for (const row of rows) {
    const botId = String(row.bot_id);
    // 1. Disconnect voice client
    await voiceClientManager.disconnectBotClient(botId).catch(() => {});

    // 2. Delete all personal uploaded audio files from disk & DB
    const files = db
      .prepare('SELECT id, filename FROM audio_files WHERE owner_bot_id = ?')
      .all(botId) as { id: string; filename: string }[];
    for (const f of files) {
      const p = path.join(audioDir, f.filename);
      if (fs.existsSync(p)) {
        try { fs.unlinkSync(p); } catch { /* ignore */ }
      }
      db.prepare('DELETE FROM audio_files WHERE id = ?').run(f.id);
    }

    // 3. Delete all personal playlists (tracks cascade)
    db.prepare('DELETE FROM playlists WHERE owner_bot_id = ?').run(botId);

    // 4. Delete bot identity & bot record
    db.prepare('DELETE FROM bot_identities WHERE bot_id = ?').run(botId);
    db.prepare('DELETE FROM bots WHERE id = ?').run(botId);

    // 5. Notify owner if online
    if (row.owner_uid) {
      const clients = await teaSpeak.getClientList().catch(() => []);
      const online = clients.find((c) => String(c.client_unique_identifier || '') === String(row.owner_uid));
      if (online?.clid) {
        await sendWizardPm(
          online.clid,
          `[COLOR=#ef4444][B]⌛ زمان بات موزیک شخصی شما به پایان رسید[/B][/COLOR] و بات همراه با تمام دیتاهایش حذف شد.`
        ).catch(() => {});
      }
    }

    db.prepare('DELETE FROM temp_music_bots WHERE bot_id = ?').run(botId);
    removed++;
  }

  return removed > 0 ? `Removed ${removed} expired temp personal music bot(s)` : null;
}
