import { db } from '../db/database';
import { teaSpeak } from '../teaspeak/connector';
import { voiceClientManager } from '../teaspeak/voiceClientManager';

export interface MusicBotConfig {
  teaspeakBotId?: string;
  teaspeakClientId?: string;
  identityString?: string;
  shouldBeConnected?: boolean;
  customConnectionEnabled?: boolean;
  serverAddress?: string;
  channelId: string;
  channelPassword?: string;
  serverPassword?: string;
  securityLevel?: number;
  nickname: string;
  idleNickname?: string;
  playingNameTemplate?: string;
  description?: string;
  volume: number;
  maxVolume?: number;
  audioQuality?: 'low' | 'medium' | 'high' | 'studio';
  eqPreset?: string;
  eqBass?: number;
  eqLowMid?: number;
  eqMid?: number;
  eqHighMid?: number;
  eqTreble?: number;
  loudnorm?: boolean;
  mode: 'voice' | 'whisper';
  autoReconnect?: boolean;
  reconnectDelaySec?: number;
  resolveWithYtDlp?: boolean;
  autoDjEnabled: boolean;
  autoDjSource?: 'playlist' | 'radio' | 'local';
  autoDjPlaylistId: string;
  autoDjRadioUrl?: string;
  autoDjLocalFileUrl?: string;
  autoDjLocalFileName?: string;
  autoPauseWhenEmpty: boolean;
  emptyPauseDelaySec?: number;
  autoResumeOnJoin: boolean;
  resumeDelaySec?: number;
  pauseWhenAllMuted?: boolean;
  autoStopAfterPausedMin?: number;
  resumeFromExactPosition?: boolean;
  prebufferFrames?: number;
  chatCommandsEnabled: boolean;
  commandPrefix: string;
  allowedGroupIds?: string[];
  adminUids?: string[];
  musicBotGroupId?: string;
  shuffle: boolean;
  repeat: 'none' | 'one' | 'all';
  intervalSec?: number;
  userPanelEnabled?: boolean;
  userPanelSlug?: string;
  userPanelPassword?: string;
}

export interface MusicRuntimeState {
  botId: string;
  connectedToServer: boolean;
  isPlaying: boolean;
  isPaused: boolean;
  currentTrack: {
    id: string;
    title: string;
    artist: string;
    url: string;
    source_type: string;
  } | null;
  queueIndex: number;
  volume: number;
  mode: 'voice' | 'whisper';
  autoDjActive: boolean;
  emptySinceMs: number | null;
  pausedAtMs?: number | null;
  joinDetectedAtMs?: number | null;
  lastReconnectAttemptMs?: number;
  lastAutoDjErrorAtMs?: number;
}

const runtimeStates = new Map<string, MusicRuntimeState>();
const recentChatCmds = new Map<string, number>();

function loadFreshMusicConfig(botId: string, fallback: MusicBotConfig): MusicBotConfig {
  try {
    const row = db.prepare('SELECT config_json FROM bots WHERE id = ?').get(botId) as { config_json?: string } | undefined;
    if (row?.config_json) return JSON.parse(row.config_json) as MusicBotConfig;
  } catch {
    // Use fallback
  }
  return fallback;
}

export function stripTsBbCode(raw: string): string {
  return String(raw || '')
    .replace(/\[URL=[^\]]*\](.*?)\[\/URL\]/gi, '$1')
    .replace(/\[URL\](.*?)\[\/URL\]/gi, '$1')
    .replace(/\[\/?(?:URL|B|I|U|COLOR[^\]]*|SIZE[^\]]*)\]/gi, '')
    .trim();
}

export function getMusicRuntimeState(botId: string, cfg: MusicBotConfig): MusicRuntimeState {
  if (!runtimeStates.has(botId)) {
    runtimeStates.set(botId, {
      botId,
      connectedToServer: voiceClientManager.isConnected(botId),
      isPlaying: false,
      isPaused: false,
      currentTrack: null,
      queueIndex: 0,
      volume: cfg.volume ?? 50,
      mode: cfg.mode || 'voice',
      autoDjActive: Boolean(cfg.autoDjEnabled),
      emptySinceMs: null,
    });
  }
  const st = runtimeStates.get(botId)!;
  st.connectedToServer = voiceClientManager.isConnected(botId);
  return st;
}

export function getAllMusicRuntimeStates(): MusicRuntimeState[] {
  return Array.from(runtimeStates.values());
}

export function getEffectiveAutoDjSource(cfg: MusicBotConfig): 'playlist' | 'radio' | 'local' {
  if (cfg.autoDjSource === 'radio' || cfg.autoDjSource === 'local' || cfg.autoDjSource === 'playlist') {
    return cfg.autoDjSource;
  }
  if (!cfg.autoDjPlaylistId && cfg.autoDjLocalFileUrl) return 'local';
  if (!cfg.autoDjPlaylistId && cfg.autoDjRadioUrl) return 'radio';
  return 'playlist';
}

export function getPlaylistTracks(playlistId?: string) {
  let targetId = playlistId;
  if (!targetId) {
    const defPl = db.prepare('SELECT id FROM playlists WHERE is_autodj_default = 1 LIMIT 1').get() as { id?: string } | undefined;
    targetId = defPl?.id;
  }
  if (!targetId) return [];
  return db
    .prepare('SELECT * FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC')
    .all(targetId) as any[];
}

export function formatMusicBotNickname(
  cfg: MusicBotConfig,
  trackTitle: string | null,
  status: 'playing' | 'paused' | 'stopped'
): string {
  const baseName = cfg.nickname || 'Jacob Music';
  if (status === 'stopped' || !trackTitle) {
    return (cfg.idleNickname || baseName).slice(0, 30);
  }
  const cleanTitle = /^https?:\/\//i.test(trackTitle.trim()) ? 'Stream' : trackTitle.trim();
  const statusIcon = status === 'paused' ? '⏸' : '▶';
  const tpl = cfg.playingNameTemplate || '🎵 {name} | {track}';
  const formatted = tpl
    .replace(/\{name\}/g, baseName)
    .replace(/\{track\}/g, cleanTitle)
    .replace(/\{status\}/g, statusIcon);
  return formatted.slice(0, 30);
}

async function syncBotNicknameOnServer(
  botId: string,
  cfg: MusicBotConfig,
  trackTitle: string | null,
  status: 'playing' | 'paused' | 'stopped'
): Promise<void> {
  const nick = formatMusicBotNickname(cfg, trackTitle, status);
  await voiceClientManager.updateNickname(botId, nick).catch(() => {});
}

export async function playTrackOnTeaSpeak(
  botId: string,
  cfg: MusicBotConfig,
  track: { id: string; title: string; artist: string; url: string; source_type: string },
  seekSec = 0
): Promise<{ title: string; artist: string }> {
  const state = getMusicRuntimeState(botId, cfg);
  if (!voiceClientManager.isConnected(botId)) {
    throw new Error('موزیک‌بات به سرور متصل نیست. ابتدا دکمه «اتصال به چنل» را بزنید.');
  }

  const resolved = await voiceClientManager.playUrl({
    botId,
    url: track.url,
    volume: state.volume,
    quality: cfg.audioQuality || 'high',
    useYtDlp: cfg.resolveWithYtDlp !== false,
    seekSec,
    prebufferFrames: cfg.prebufferFrames ?? 8,
    eq: {
      eqPreset: cfg.eqPreset,
      eqBass: cfg.eqBass,
      eqLowMid: cfg.eqLowMid,
      eqMid: cfg.eqMid,
      eqHighMid: cfg.eqHighMid,
      eqTreble: cfg.eqTreble,
      loudnorm: cfg.loudnorm,
    },
    onTrackEnd: () => {
      const freshCfg = loadFreshMusicConfig(botId, cfg);
      const freshState = getMusicRuntimeState(botId, freshCfg);
      const handleFail = () => {
        freshState.isPlaying = false;
        freshState.isPaused = false;
        freshState.lastAutoDjErrorAtMs = Date.now();
        syncBotNicknameOnServer(botId, freshCfg, null, 'stopped').catch(() => {});
      };

      if (freshState.autoDjActive) {
        const srcMode = getEffectiveAutoDjSource(freshCfg);
        if (freshCfg.repeat === 'one' && freshState.currentTrack) {
          playTrackOnTeaSpeak(botId, freshCfg, freshState.currentTrack).catch(handleFail);
          return;
        }
        if (srcMode === 'local' && freshCfg.autoDjLocalFileUrl) {
          if (freshCfg.repeat !== 'none') {
            playTrackOnTeaSpeak(botId, freshCfg, {
              id: 'local_loop',
              title: freshCfg.autoDjLocalFileName || 'Local Audio',
              artist: '',
              url: freshCfg.autoDjLocalFileUrl,
              source_type: 'local',
            }).catch(handleFail);
            return;
          }
        } else if (srcMode === 'radio' && freshCfg.autoDjRadioUrl) {
          controlMusicBot(botId, freshCfg, 'radio', { url: freshCfg.autoDjRadioUrl }).catch(handleFail);
          return;
        } else if (srcMode === 'playlist') {
          const tracks = getPlaylistTracks(freshCfg.autoDjPlaylistId);
          if (tracks.length > 0) {
            if (freshCfg.repeat === 'none' && !freshCfg.shuffle && freshState.queueIndex >= tracks.length - 1) {
              freshState.isPlaying = false;
              freshState.isPaused = false;
              syncBotNicknameOnServer(botId, freshCfg, null, 'stopped').catch(() => {});
              return;
            }
            controlMusicBot(botId, freshCfg, 'next').catch(handleFail);
            return;
          }
        }
      }
      freshState.isPlaying = false;
      freshState.isPaused = false;
      syncBotNicknameOnServer(botId, freshCfg, null, 'stopped').catch(() => {});
    },
  });

  const rawTitle = (track.title || '').trim();
  const titleIsUrlOrEmpty = !rawTitle || rawTitle === track.url || /^https?:\/\//i.test(rawTitle) || /^ytsearch\d*:/i.test(rawTitle);
  const finalTitle = titleIsUrlOrEmpty
    ? resolved?.title || (track.source_type === 'radio' ? 'Live Radio' : 'Audio Stream')
    : rawTitle;
  const finalArtist = track.artist || resolved?.artist || '';

  state.currentTrack = {
    ...track,
    title: finalTitle,
    artist: finalArtist,
  };
  state.isPlaying = true;
  state.isPaused = false;
  state.emptySinceMs = null;
  state.lastAutoDjErrorAtMs = undefined;
  await syncBotNicknameOnServer(botId, cfg, finalTitle, 'playing');
  return { title: finalTitle, artist: finalArtist };
}

export async function applyLiveMusicConfig(
  botId: string,
  prevCfg: MusicBotConfig,
  nextCfg: MusicBotConfig
): Promise<void> {
  const state = getMusicRuntimeState(botId, nextCfg);
  state.autoDjActive = Boolean(nextCfg.autoDjEnabled);
  state.mode = nextCfg.mode || 'voice';
  if (typeof nextCfg.volume === 'number') {
    state.volume = Math.max(0, Math.min(100, nextCfg.volume));
    voiceClientManager.setVolume(botId, state.volume);
  }

  const audioChanged =
    prevCfg.audioQuality !== nextCfg.audioQuality ||
    prevCfg.eqPreset !== nextCfg.eqPreset ||
    prevCfg.eqBass !== nextCfg.eqBass ||
    prevCfg.eqLowMid !== nextCfg.eqLowMid ||
    prevCfg.eqMid !== nextCfg.eqMid ||
    prevCfg.eqHighMid !== nextCfg.eqHighMid ||
    prevCfg.eqTreble !== nextCfg.eqTreble ||
    prevCfg.loudnorm !== nextCfg.loudnorm;

  if (audioChanged && state.isPlaying && state.currentTrack && voiceClientManager.isConnected(botId)) {
    const session = voiceClientManager.getSession(botId);
    const curSec = state.currentTrack.source_type === 'radio' ? 0 : voiceClientManager.getPlayedSeconds(botId);
    // Hot-swap decoder/encoder seamlessly using cached stream URL (no stop, no yt-dlp re-fetch)
    if (session?.resolvedStreamUrl) {
      await voiceClientManager
        .playUrl({
          botId,
          url: state.currentTrack.url,
          resolvedStreamUrl: session.resolvedStreamUrl,
          volume: state.volume,
          quality: nextCfg.audioQuality || 'high',
          seekSec: curSec,
          prebufferFrames: nextCfg.prebufferFrames ?? 5,
          seamless: true,
          eq: {
            eqPreset: nextCfg.eqPreset,
            eqBass: nextCfg.eqBass,
            eqLowMid: nextCfg.eqLowMid,
            eqMid: nextCfg.eqMid,
            eqHighMid: nextCfg.eqHighMid,
            eqTreble: nextCfg.eqTreble,
            loudnorm: nextCfg.loudnorm,
          },
        })
        .catch(() => {});
    } else {
      await playTrackOnTeaSpeak(botId, nextCfg, state.currentTrack, curSec).catch(() => {});
    }
  }
}

export async function controlMusicBot(
  botId: string,
  cfg: MusicBotConfig,
  action: string,
  payload?: any
): Promise<MusicRuntimeState> {
  const state = getMusicRuntimeState(botId, cfg);

  switch (action) {
    case 'play': {
      if (payload?.url) {
        const cleanUrl = stripTsBbCode(String(payload.url));
        const rawTitle = payload.title ? String(payload.title).trim() : '';
        await playTrackOnTeaSpeak(botId, cfg, {
          id: 'custom',
          title: rawTitle && rawTitle !== cleanUrl && !/^https?:\/\//i.test(rawTitle) ? rawTitle : '',
          artist: payload.artist || '',
          url: cleanUrl,
          source_type: payload.source_type || 'youtube',
        });
        break;
      }
      const srcMode = payload?.playlistId ? 'playlist' : getEffectiveAutoDjSource(cfg);
      if (srcMode === 'local' && cfg.autoDjLocalFileUrl) {
        await playTrackOnTeaSpeak(botId, cfg, {
          id: 'local_loop',
          title: cfg.autoDjLocalFileName || 'Local Audio',
          artist: '',
          url: cfg.autoDjLocalFileUrl,
          source_type: 'local',
        });
      } else if (srcMode === 'radio' && cfg.autoDjRadioUrl) {
        await playTrackOnTeaSpeak(botId, cfg, {
          id: 'radio',
          title: 'Live Radio',
          artist: '',
          url: cfg.autoDjRadioUrl,
          source_type: 'radio',
        });
      } else {
        const plId = payload?.playlistId || cfg.autoDjPlaylistId;
        const tracks = getPlaylistTracks(plId);
        if (tracks.length > 0) {
          const idx = typeof payload?.index === 'number' ? payload.index : state.queueIndex % tracks.length;
          state.queueIndex = idx;
          await playTrackOnTeaSpeak(botId, cfg, tracks[idx]);
        }
      }
      break;
    }

    case 'radio': {
      const radioUrl = stripTsBbCode(String(payload?.url || cfg.autoDjRadioUrl || ''));
      if (radioUrl) {
        await playTrackOnTeaSpeak(botId, cfg, {
          id: 'radio',
          title: payload?.title || 'Live Radio Stream',
          artist: '',
          url: radioUrl,
          source_type: 'radio',
        });
      }
      break;
    }

    case 'pause': {
      voiceClientManager.pauseAudio(botId);
      state.isPaused = true;
      state.isPlaying = false;
      state.pausedAtMs = Date.now();
      state.joinDetectedAtMs = null;
      await syncBotNicknameOnServer(botId, cfg, state.currentTrack?.title || null, 'paused');
      break;
    }

    case 'resume': {
      const resumed = voiceClientManager.resumeAudio(botId);
      if (!resumed && state.currentTrack) {
        const seekSec =
          cfg.resumeFromExactPosition !== false && state.currentTrack.source_type !== 'radio'
            ? voiceClientManager.getPlayedSeconds(botId)
            : 0;
        await playTrackOnTeaSpeak(botId, cfg, state.currentTrack, seekSec);
      } else if (!state.currentTrack) {
        await controlMusicBot(botId, cfg, 'play');
        break;
      }
      state.isPaused = false;
      state.isPlaying = true;
      state.emptySinceMs = null;
      state.pausedAtMs = null;
      state.joinDetectedAtMs = null;
      await syncBotNicknameOnServer(botId, cfg, state.currentTrack?.title || null, 'playing');
      break;
    }

    case 'stop': {
      voiceClientManager.stopAudio(botId);
      state.isPlaying = false;
      state.isPaused = false;
      state.pausedAtMs = null;
      state.joinDetectedAtMs = null;
      state.currentTrack = null;
      await syncBotNicknameOnServer(botId, cfg, null, 'stopped');
      break;
    }

    case 'next': {
      const tracks = getPlaylistTracks(cfg.autoDjPlaylistId);
      if (tracks.length > 0) {
        if (cfg.shuffle && tracks.length > 1) {
          let nextIdx = state.queueIndex;
          while (nextIdx === state.queueIndex) {
            nextIdx = Math.floor(Math.random() * tracks.length);
          }
          state.queueIndex = nextIdx;
        } else {
          state.queueIndex = (state.queueIndex + 1) % tracks.length;
        }
        await playTrackOnTeaSpeak(botId, cfg, tracks[state.queueIndex]);
      }
      break;
    }

    case 'prev': {
      const tracks = getPlaylistTracks(cfg.autoDjPlaylistId);
      if (tracks.length > 0) {
        state.queueIndex = (state.queueIndex - 1 + tracks.length) % tracks.length;
        await playTrackOnTeaSpeak(botId, cfg, tracks[state.queueIndex]);
      }
      break;
    }

    case 'volume': {
      const maxV = Math.min(100, cfg.maxVolume ?? 100);
      const vol = Math.max(0, Math.min(maxV, Number(payload?.volume ?? 50)));
      state.volume = vol;
      voiceClientManager.setVolume(botId, vol);
      break;
    }

    case 'mode': {
      const mode = payload?.mode === 'whisper' ? 'whisper' : 'voice';
      state.mode = mode;
      break;
    }

    case 'autodj': {
      const nextVal = typeof payload?.enabled === 'boolean' ? payload.enabled : !state.autoDjActive;
      state.autoDjActive = nextVal;
      const fresh = loadFreshMusicConfig(botId, cfg);
      db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(
        JSON.stringify({ ...fresh, autoDjEnabled: nextVal }),
        botId
      );
      break;
    }
  }

  return state;
}

async function getHumanListenerCount(
  botId: string,
  cfg: MusicBotConfig
): Promise<{ total: number; unmuted: number } | null> {
  if (!cfg.channelId) return null;
  if (!cfg.pauseWhenAllMuted) {
    const direct = await voiceClientManager.getChannelListenersCount(botId, cfg.channelId);
    if (direct !== null) return { total: direct, unmuted: direct };
  }

  try {
    const clients = await teaSpeak.getClientList();
    const botClids = voiceClientManager.getConnectedClids();
    const myClid = voiceClientManager.getSession(botId)?.clid || cfg.teaspeakClientId || '';
    const humans = clients.filter((c) => {
      if (String(c.cid) !== String(cfg.channelId)) return false;
      if (c.client_type !== '0') return false;
      const clid = String(c.clid || '');
      if (clid && (clid === String(myClid) || botClids.has(clid))) return false;
      return true;
    });
    const unmuted = humans.filter((c) => String(c.client_output_muted || '0') !== '1').length;
    return { total: humans.length, unmuted };
  } catch {
    const direct = await voiceClientManager.getChannelListenersCount(botId, cfg.channelId);
    if (direct !== null) return { total: direct, unmuted: direct };
    return null;
  }
}

export async function checkEmptyAndAutoPauseResume(
  botId: string,
  cfg: MusicBotConfig
): Promise<string | null> {
  if (!voiceClientManager.isConnected(botId)) return null;
  const state = getMusicRuntimeState(botId, cfg);

  // Auto-stop if paused longer than autoStopAfterPausedMin
  if (
    state.isPaused &&
    state.pausedAtMs &&
    cfg.autoStopAfterPausedMin &&
    cfg.autoStopAfterPausedMin > 0
  ) {
    if (Date.now() - state.pausedAtMs >= cfg.autoStopAfterPausedMin * 60 * 1000) {
      await controlMusicBot(botId, cfg, 'stop');
      return `Auto-stopped after ${cfg.autoStopAfterPausedMin} min pause`;
    }
  }

  if (!cfg.autoPauseWhenEmpty || !cfg.channelId) return null;

  const counts = await getHumanListenerCount(botId, cfg);
  if (counts === null) return null;

  const effectiveListeners = cfg.pauseWhenAllMuted ? counts.unmuted : counts.total;
  const pauseDelayMs = Math.max(3, cfg.emptyPauseDelaySec ?? 15) * 1000;
  const resumeDelayMs = Math.max(0, cfg.resumeDelaySec ?? 1) * 1000;

  if (effectiveListeners === 0) {
    state.joinDetectedAtMs = null;
    if (state.isPlaying && !state.isPaused) {
      if (state.emptySinceMs === null) {
        state.emptySinceMs = Date.now();
      } else if (Date.now() - state.emptySinceMs >= pauseDelayMs) {
        await controlMusicBot(botId, cfg, 'pause');
        return cfg.pauseWhenAllMuted && counts.total > 0
          ? 'Auto-paused (all listeners muted)'
          : 'Auto-paused (channel empty)';
      }
    }
  } else if (effectiveListeners > 0) {
    state.emptySinceMs = null;
    if (state.isPaused && cfg.autoResumeOnJoin) {
      if (!state.joinDetectedAtMs) {
        state.joinDetectedAtMs = Date.now();
      }
      if (Date.now() - state.joinDetectedAtMs >= resumeDelayMs) {
        await controlMusicBot(botId, cfg, 'resume');
        return 'Auto-resumed (listener joined)';
      }
    }
  }
  return null;
}

export async function handleMusicBotTextMessage(
  botId: string,
  msg: { invokerId: string; invokerName: string; message: string; targetMode?: number },
  logFn?: (level: 'info' | 'warn' | 'error', text: string) => void
): Promise<void> {
  const row = db.prepare('SELECT id, name, config_json FROM bots WHERE id = ?').get(botId) as any;
  if (!row) return;
  const cfg = JSON.parse(row.config_json || '{}') as MusicBotConfig & { panelBaseUrl?: string };
  const prefix = (cfg.commandPrefix || '!').trim() || '!';
  const text = (msg.message || '').trim();
  if (cfg.chatCommandsEnabled === false || !text.startsWith(prefix)) return;

  // Ignore the bot's own messages
  const myClid = voiceClientManager.getSession(botId)?.clid || cfg.teaspeakClientId || '';
  if (myClid && msg.invokerId && String(msg.invokerId) === String(myClid)) return;

  // Deduplicate simultaneous UDP client + ServerQuery notifications
  const now = Date.now();
  const dedupKey = `${botId}:${msg.invokerId}:${text}`;
  const lastSeen = recentChatCmds.get(dedupKey) || 0;
  if (now - lastSeen < 1500) return;
  recentChatCmds.set(dedupKey, now);
  if (recentChatCmds.size > 200) {
    for (const [k, t] of recentChatCmds.entries()) {
      if (now - t > 10000) recentChatCmds.delete(k);
    }
  }

  const parts = text.slice(prefix.length).trim().split(/\s+/);
  const cmd = (parts[0] || '').toLowerCase();
  const rawArg = parts.slice(1).join(' ').trim();
  const arg = stripTsBbCode(rawArg);
  if (!cmd) return;

  const isChannelMsg = Number(msg.targetMode ?? 2) === 2;
  const reply = async (body: string) => {
    if (isChannelMsg) {
      const ok = await voiceClientManager.sendChannelMessage(botId, body, cfg.channelId);
      if (ok) return;
    }
    if (msg.invokerId) {
      await voiceClientManager.sendPrivateMessage(botId, msg.invokerId, body);
    }
  };

  // Enforce per-bot dedicated admins/groups if configured
  const hasPerBotRestrictions =
    (cfg.adminUids && cfg.adminUids.length > 0) ||
    (cfg.allowedGroupIds && cfg.allowedGroupIds.length > 0);
  const publicCmds = new Set(['help', 'commands', 'np']);
  if (hasPerBotRestrictions && !publicCmds.has(cmd)) {
    const allowed = await voiceClientManager.isClientRankedOrAllowed(
      botId,
      msg.invokerId,
      cfg.allowedGroupIds,
      cfg.adminUids
    );
    if (!allowed) {
      await reply(
        `[COLOR=#ef4444][B]⛔ دسترسی ندارید![/B][/COLOR] فقط ادمین‌های اختصاصی بات [B]${row.name}[/B] مجاز به اجرای دستور [COLOR=#38bdf8]${prefix}${cmd}[/COLOR] هستند.`
      );
      return;
    }
  }

  try {
    if ((cmd === 'play' || cmd === 'yt') && arg) {
      const targetUrl = /^https?:\/\//i.test(arg) || /^ytsearch\d*:/i.test(arg) || arg.startsWith('/api/music/')
        ? arg
        : `ytsearch1:${arg}`;
      const st = await controlMusicBot(botId, cfg, 'play', { url: targetUrl });
      await reply(
        `[COLOR=#22c55e][B]▶ در حال پخش:[/B][/COLOR] [B]${st.currentTrack?.title || arg}[/B]`
      );
    } else if (cmd === 'play') {
      const st = await controlMusicBot(botId, cfg, 'play');
      await reply(
        st.currentTrack
          ? `[COLOR=#22c55e][B]▶ در حال پخش:[/B][/COLOR] [B]${st.currentTrack.title}[/B]`
          : `[COLOR=#f59e0b][B]ℹ️ پلی‌لیست خالی است.[/B][/COLOR]`
      );
    } else if (cmd === 'radio' && arg) {
      await controlMusicBot(botId, cfg, 'radio', { url: arg });
      await reply(`[COLOR=#22c55e][B]📻 پخش رادیو:[/B][/COLOR] [COLOR=#38bdf8]${arg}[/COLOR]`);
    } else if (cmd === 'skip' || cmd === 'next') {
      const st = await controlMusicBot(botId, cfg, 'next');
      await reply(
        st.currentTrack
          ? `[COLOR=#38bdf8][B]⏭️ ترک بعدی:[/B][/COLOR] [B]${st.currentTrack.title}[/B]`
          : `[COLOR=#f59e0b][B]⏭️ ترک بعدی موجود نیست.[/B][/COLOR]`
      );
    } else if (cmd === 'prev') {
      const st = await controlMusicBot(botId, cfg, 'prev');
      await reply(
        st.currentTrack
          ? `[COLOR=#38bdf8][B]⏮️ ترک قبلی:[/B][/COLOR] [B]${st.currentTrack.title}[/B]`
          : `[COLOR=#f59e0b][B]⏮️ ترک قبلی موجود نیست.[/B][/COLOR]`
      );
    } else if (cmd === 'pause') {
      await controlMusicBot(botId, cfg, 'pause');
      await reply(`[COLOR=#f59e0b][B]⏸️ پخش موقتاً متوقف شد.[/B][/COLOR]`);
    } else if (cmd === 'resume') {
      const st = await controlMusicBot(botId, cfg, 'resume');
      await reply(
        st.currentTrack
          ? `[COLOR=#22c55e][B]▶ ادامه پخش:[/B][/COLOR] [B]${st.currentTrack.title}[/B]`
          : `[COLOR=#22c55e][B]▶ پخش ادامه یافت.[/B][/COLOR]`
      );
    } else if (cmd === 'stop') {
      await controlMusicBot(botId, cfg, 'stop');
      await reply(`[COLOR=#ef4444][B]⏹️ پخش به‌طور کامل متوقف شد.[/B][/COLOR]`);
    } else if ((cmd === 'vol' || cmd === 'volume') && arg) {
      const vol = parseInt(arg, 10);
      if (!Number.isNaN(vol)) {
        const st = await controlMusicBot(botId, cfg, 'volume', { volume: vol });
        await reply(`[COLOR=#38bdf8][B]🔊 ولوم تنظیم شد روی:[/B][/COLOR] [COLOR=#22c55e][B]${st.volume}%[/B][/COLOR]`);
      } else {
        await reply(`[COLOR=#f59e0b][B]⚠️ فرمت صحیح:[/B][/COLOR] [B]${prefix}vol <0-100>[/B]`);
      }
    } else if (cmd === 'np') {
      const st = getMusicRuntimeState(botId, cfg);
      await reply(
        st.currentTrack
          ? `[COLOR=#38bdf8][B]🎵 در حال پخش:[/B][/COLOR] [B]${st.currentTrack.title}[/B] [COLOR=#94a3b8](Vol: ${st.volume}%)[/COLOR]`
          : `[COLOR=#94a3b8][B]⏹️ در حال حاضر چیزی پخش نمی‌شود.[/B][/COLOR]`
      );
    } else if (cmd === 'autodj') {
      const st = await controlMusicBot(botId, cfg, 'autodj');
      await reply(
        `[COLOR=#a855f7][B]✨ Auto-DJ:[/B][/COLOR] ${st.autoDjActive ? '[COLOR=#22c55e][B]روشن (ON)[/B][/COLOR]' : '[COLOR=#ef4444][B]خاموش (OFF)[/B][/COLOR]'}`
      );
    } else if (cmd === 'eq' && arg) {
      const nextCfg = { ...cfg, eqPreset: arg };
      db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(JSON.stringify(nextCfg), botId);
      await applyLiveMusicConfig(botId, cfg, nextCfg);
      await reply(`[COLOR=#38bdf8][B]🎛️ اکولایزر تغییر کرد به:[/B][/COLOR] [B]${arg}[/B]`);
    } else if (cmd === 'link') {
      const allowed = await voiceClientManager.isClientRankedOrAllowed(
        botId,
        msg.invokerId,
        cfg.allowedGroupIds,
        cfg.adminUids
      );
      if (!allowed) {
        await reply(`[COLOR=#ef4444][B]⛔ فقط ادمین‌های این بات می‌توانند لینک پنل را دریافت کنند.[/B][/COLOR]`);
        return;
      }
      if (!cfg.userPanelEnabled) {
        await reply(`[COLOR=#f59e0b][B]ℹ️ پنل کاربری برای این بات فعال نشده است.[/B][/COLOR]`);
        return;
      }
      const slug = (cfg.userPanelSlug || botId).trim();
      const base = (cfg.panelBaseUrl || process.env.PUBLIC_URL || '').replace(/\/$/, '');
      const url = base ? `${base}/player/${encodeURIComponent(slug)}` : `/player/${encodeURIComponent(slug)}`;
      await voiceClientManager.sendPrivateMessage(
        botId,
        msg.invokerId,
        `[COLOR=#38bdf8][B]🔗 پنل شخصی ${row.name}:[/B][/COLOR] [URL]${url}[/URL]`
      );
    } else if (cmd === 'come' || cmd === 'join' || cmd === 'move') {
      let targetCid = '';
      if (cmd === 'move' && arg) {
        targetCid = arg.replace(/[^\d]/g, '');
      } else if (msg.invokerId) {
        const invInfo = await teaSpeak.getClientInfo(msg.invokerId).catch(() => null);
        targetCid = String(invInfo?.cid || '');
      }
      if (!targetCid) {
        await reply(`[COLOR=#ef4444][B]❌ چنل مقصد پیدا نشد.[/B][/COLOR]`);
      } else {
        const moved = await voiceClientManager.moveBotToChannel(botId, targetCid);
        if (moved) {
          const fresh = loadFreshMusicConfig(botId, cfg);
          db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(
            JSON.stringify({ ...fresh, channelId: targetCid }),
            botId
          );
          await reply(`[COLOR=#22c55e][B]📍 بات به چنل #${targetCid} منتقل شد.[/B][/COLOR]`);
        } else {
          await reply(`[COLOR=#ef4444][B]❌ انتقال بات به چنل #${targetCid} ناموفق بود.[/B][/COLOR]`);
        }
      }
    } else if (cmd === 'help' || cmd === 'commands') {
      await reply(
        `[COLOR=#38bdf8][B]📋 دستورات ${row.name}:[/B][/COLOR] ` +
          `[B]${prefix}play[/B] <لینک/نام> | [B]${prefix}radio[/B] <لینک> | [B]${prefix}pause[/B] | [B]${prefix}resume[/B] | ` +
          `[B]${prefix}stop[/B] | [B]${prefix}skip[/B] | [B]${prefix}prev[/B] | [B]${prefix}vol[/B] <0-100> | ` +
          `[B]${prefix}np[/B] | [B]${prefix}autodj[/B] | [B]${prefix}eq[/B] <preset> | [B]${prefix}come[/B] | [B]${prefix}move[/B] <cid> | [B]${prefix}link[/B]`
      );
    } else {
      await reply(
        `[COLOR=#ef4444][B]❌ دستور اشتباه است:[/B][/COLOR] [B]${prefix}${cmd}[/B] — برای مشاهده لیست دستورات [COLOR=#38bdf8][B]${prefix}help[/B][/COLOR] را ارسال کنید.`
      );
    }
  } catch (err: any) {
    logFn?.('error', `[${row.name}] Chat command error (${prefix}${cmd}): ${err.message}`);
    await reply(`[COLOR=#ef4444][B]❌ خطا:[/B][/COLOR] ${String(err.message || err).slice(0, 180)}`).catch(() => {});
  }
}

export async function connectMusicBotClient(
  botId: string,
  cfg: MusicBotConfig,
  logFn?: (level: 'info' | 'warn' | 'error', text: string) => void
): Promise<{ clid: string; identityString: string }> {
  const conn = await voiceClientManager.connectBotClient({
    botId,
    nickname: cfg.idleNickname || cfg.nickname || 'Jacob Music',
    serverAddress:
      cfg.customConnectionEnabled && cfg.serverAddress?.trim()
        ? cfg.serverAddress.trim()
        : undefined,
    channelId: cfg.channelId,
    channelPassword: cfg.channelPassword,
    serverPassword: cfg.serverPassword,
    securityLevel: cfg.securityLevel,
    identityString: cfg.identityString,
    onLog: (m) => logFn?.('info', m),
    onDisconnected: (r) => logFn?.('warn', `Client disconnected: ${r}`),
    onChannelActivity: () => {
      const row = db.prepare('SELECT config_json FROM bots WHERE id = ?').get(botId) as any;
      if (row) {
        checkEmptyAndAutoPauseResume(botId, JSON.parse(row.config_json || '{}')).catch(() => {});
      }
    },
    onTextMessage: (msg) => {
      handleMusicBotTextMessage(botId, msg, logFn).catch(() => {});
    },
  });

  // Automatically assign the existing Music BOT server role (never creates a new group)
  if (conn.clid && !cfg.customConnectionEnabled) {
    (async () => {
      const explicitId = String(cfg.musicBotGroupId || '').trim();
      const targetSgid = explicitId || (await teaSpeak.findServerGroupIdByName('Music BOT'));
      if (!targetSgid) return;
      const info = await teaSpeak.getClientInfo(conn.clid);
      const cldbid = String(info?.client_database_id || '');
      if (cldbid) {
        await teaSpeak.addClientToServerGroup(targetSgid, cldbid);
      }
    })().catch(() => {});
  }

  return conn;
}

export async function runAutoDjTick(botId: string, cfg: MusicBotConfig): Promise<string> {
  const state = getMusicRuntimeState(botId, cfg);
  const connected = voiceClientManager.isConnected(botId);
  state.connectedToServer = connected;

  // Auto-Reconnect watchdog if bot should be connected (never overlap an in-flight connect)
  if (!connected && cfg.shouldBeConnected && cfg.autoReconnect !== false) {
    if (voiceClientManager.isConnecting(botId)) {
      return 'Reconnecting...';
    }
    const delayMs = Math.max(15, cfg.reconnectDelaySec ?? 15) * 1000;
    const now = Date.now();
    if (!state.lastReconnectAttemptMs || now - state.lastReconnectAttemptMs >= delayMs) {
      state.lastReconnectAttemptMs = now;
      try {
        const res = await connectMusicBotClient(botId, cfg);
        const freshCfg = loadFreshMusicConfig(botId, cfg);
        const nextCfg: MusicBotConfig = {
          ...freshCfg,
          teaspeakClientId: res.clid,
          identityString: res.identityString,
        };
        db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(JSON.stringify(nextCfg), botId);
        state.connectedToServer = true;
        return `Auto-reconnected normal client to channel #${freshCfg.channelId}`;
      } catch (err: any) {
        return `Reconnect failed: ${err.message}`;
      }
    }
  }

  if (!connected) {
    return 'Disconnected';
  }

  // Keep runtime autoDjActive in sync with DB config
  state.autoDjActive = Boolean(cfg.autoDjEnabled);

  // Empty channel auto-pause & exact-spot auto-resume
  if (cfg.autoPauseWhenEmpty && cfg.channelId) {
    const activityMsg = await checkEmptyAndAutoPauseResume(botId, cfg);
    if (activityMsg) return activityMsg;
  }

  // Auto-DJ: start playing if active & idle (with cooldown after errors)
  if (state.autoDjActive && !state.isPlaying && !state.isPaused) {
    if (state.lastAutoDjErrorAtMs && Date.now() - state.lastAutoDjErrorAtMs < 15000) {
      return 'Auto-DJ cooling down after error';
    }
    const srcMode = getEffectiveAutoDjSource(cfg);
    try {
      if (srcMode === 'local' && cfg.autoDjLocalFileUrl) {
        await controlMusicBot(botId, cfg, 'play');
        return `Auto-DJ playing local file: ${cfg.autoDjLocalFileName || 'Local Audio'}`;
      } else if (srcMode === 'radio' && cfg.autoDjRadioUrl) {
        await controlMusicBot(botId, cfg, 'radio', { url: cfg.autoDjRadioUrl });
        return `Auto-DJ playing radio`;
      } else if (srcMode === 'playlist') {
        const tracks = getPlaylistTracks(cfg.autoDjPlaylistId);
        if (tracks.length > 0) {
          await controlMusicBot(botId, cfg, 'play');
          return `Auto-DJ playing: ${state.currentTrack?.title || 'track'}`;
        }
      }
    } catch (err: any) {
      state.isPlaying = false;
      state.isPaused = false;
      state.lastAutoDjErrorAtMs = Date.now();
      return `Auto-DJ error: ${err.message}`;
    }
  }

  return state.isPlaying
    ? `Playing: ${state.currentTrack?.title || 'Stream'}`
    : state.isPaused
    ? `Paused: ${state.currentTrack?.title || 'Stream'}`
    : 'Connected (Idle)';
}
