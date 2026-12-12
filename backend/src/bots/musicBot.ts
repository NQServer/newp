import { db } from '../db/database';
import { teaSpeak } from '../teaspeak/connector';
import { voiceClientManager } from '../teaspeak/voiceClientManager';

export interface MusicBotConfig {
  teaspeakBotId?: string;
  teaspeakClientId?: string;
  identityString?: string;
  shouldBeConnected?: boolean;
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
}

const runtimeStates = new Map<string, MusicRuntimeState>();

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
  if (!playlistId) return [];
  return db
    .prepare('SELECT * FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC')
    .all(playlistId) as any[];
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
  const statusIcon = status === 'paused' ? '⏸' : '▶';
  const tpl = cfg.playingNameTemplate || '🎵 {name} | {track}';
  const formatted = tpl
    .replace(/\{name\}/g, baseName)
    .replace(/\{track\}/g, trackTitle)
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
): Promise<void> {
  const state = getMusicRuntimeState(botId, cfg);
  if (!voiceClientManager.isConnected(botId)) {
    throw new Error('موزیک‌بات به سرور متصل نیست. ابتدا دکمه «اتصال به چنل» را بزنید.');
  }

  await voiceClientManager.playUrl({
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
      if (state.autoDjActive) {
        const srcMode = getEffectiveAutoDjSource(cfg);
        if (cfg.repeat === 'one' && state.currentTrack) {
          playTrackOnTeaSpeak(botId, cfg, state.currentTrack).catch(() => {});
          return;
        }
        if (srcMode === 'local' && cfg.autoDjLocalFileUrl) {
          if (cfg.repeat !== 'none') {
            playTrackOnTeaSpeak(botId, cfg, {
              id: 'local_loop',
              title: cfg.autoDjLocalFileName || 'Local Audio',
              artist: '',
              url: cfg.autoDjLocalFileUrl,
              source_type: 'local',
            }).catch(() => {});
            return;
          }
        } else if (srcMode === 'radio' && cfg.autoDjRadioUrl) {
          controlMusicBot(botId, cfg, 'radio', { url: cfg.autoDjRadioUrl }).catch(() => {});
          return;
        } else if (srcMode === 'playlist') {
          const tracks = getPlaylistTracks(cfg.autoDjPlaylistId);
          if (tracks.length > 0) {
            if (cfg.repeat === 'none' && !cfg.shuffle && state.queueIndex >= tracks.length - 1) {
              state.isPlaying = false;
              state.isPaused = false;
              syncBotNicknameOnServer(botId, cfg, null, 'stopped').catch(() => {});
              return;
            }
            controlMusicBot(botId, cfg, 'next').catch(() => {});
            return;
          }
        }
      }
      state.isPlaying = false;
      state.isPaused = false;
      syncBotNicknameOnServer(botId, cfg, null, 'stopped').catch(() => {});
    },
  });

  state.currentTrack = track;
  state.isPlaying = true;
  state.isPaused = false;
  state.emptySinceMs = null;
  await syncBotNicknameOnServer(botId, cfg, track.title, 'playing');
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
    const curSec = state.currentTrack.source_type === 'radio' ? 0 : voiceClientManager.getPlayedSeconds(botId);
    await playTrackOnTeaSpeak(botId, nextCfg, state.currentTrack, curSec).catch(() => {});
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
        await playTrackOnTeaSpeak(botId, cfg, {
          id: 'custom',
          title: payload.title || payload.url,
          artist: payload.artist || '',
          url: payload.url,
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
      const radioUrl = payload?.url || cfg.autoDjRadioUrl;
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
        state.queueIndex = cfg.shuffle
          ? Math.floor(Math.random() * tracks.length)
          : (state.queueIndex + 1) % tracks.length;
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
      state.autoDjActive = typeof payload?.enabled === 'boolean' ? payload.enabled : !state.autoDjActive;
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
  const prefix = cfg.commandPrefix || '!';
  const text = (msg.message || '').trim();
  if (cfg.chatCommandsEnabled === false || !text.startsWith(prefix)) return;

  const parts = text.slice(prefix.length).trim().split(/\s+/);
  const cmd = (parts[0] || '').toLowerCase();
  const arg = parts.slice(1).join(' ').trim();
  if (!cmd) return;

  const reply = async (body: string) => {
    if (msg.invokerId) {
      await voiceClientManager.sendPrivateMessage(botId, msg.invokerId, body);
    }
  };

  try {
    if ((cmd === 'play' || cmd === 'yt') && arg) {
      await controlMusicBot(botId, cfg, 'play', { url: arg });
      await reply(`▶ Playing: ${arg}`);
    } else if (cmd === 'play') {
      await controlMusicBot(botId, cfg, 'play');
    } else if (cmd === 'radio' && arg) {
      await controlMusicBot(botId, cfg, 'radio', { url: arg });
      await reply(`📻 Playing radio: ${arg}`);
    } else if (cmd === 'skip' || cmd === 'next') {
      await controlMusicBot(botId, cfg, 'next');
    } else if (cmd === 'prev') {
      await controlMusicBot(botId, cfg, 'prev');
    } else if (cmd === 'pause') {
      await controlMusicBot(botId, cfg, 'pause');
      await reply('⏸️ Paused.');
    } else if (cmd === 'resume') {
      await controlMusicBot(botId, cfg, 'resume');
      await reply('▶ Resumed.');
    } else if (cmd === 'stop') {
      await controlMusicBot(botId, cfg, 'stop');
      await reply('⏹️ Stopped.');
    } else if ((cmd === 'vol' || cmd === 'volume') && arg) {
      const vol = parseInt(arg, 10);
      if (!Number.isNaN(vol)) {
        const st = await controlMusicBot(botId, cfg, 'volume', { volume: vol });
        await reply(`🔊 Volume: ${st.volume}%`);
      }
    } else if (cmd === 'np') {
      const st = getMusicRuntimeState(botId, cfg);
      await reply(st.currentTrack ? `🎵 Now Playing: ${st.currentTrack.title}` : '⏹️ Nothing playing');
    } else if (cmd === 'autodj') {
      const st = await controlMusicBot(botId, cfg, 'autodj');
      await reply(`✨ Auto-DJ: ${st.autoDjActive ? 'ON' : 'OFF'}`);
    } else if (cmd === 'eq' && arg) {
      const nextCfg = { ...cfg, eqPreset: arg };
      db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(JSON.stringify(nextCfg), botId);
      await applyLiveMusicConfig(botId, cfg, nextCfg);
      await reply(`🎛️ EQ preset set to: ${arg}`);
    } else if (cmd === 'link') {
      const allowed = await voiceClientManager.isClientRankedOrAllowed(
        botId,
        msg.invokerId,
        cfg.allowedGroupIds
      );
      if (!allowed) {
        await reply('⛔ Only admins and ranked users can request the player link.');
        return;
      }
      if (!cfg.userPanelEnabled) {
        await reply('ℹ️ User player panel is not enabled for this bot yet.');
        return;
      }
      const slug = (cfg.userPanelSlug || botId).trim();
      const base = (cfg.panelBaseUrl || process.env.PUBLIC_URL || '').replace(/\/$/, '');
      const url = base ? `${base}/player/${encodeURIComponent(slug)}` : `/player/${encodeURIComponent(slug)}`;
      await reply(`🔗 ${row.name} Player Panel: ${url}`);
    } else if (cmd === 'help' || cmd === 'commands') {
      await reply(
        `📋 Commands: ${prefix}play <url>, ${prefix}radio <url>, ${prefix}pause, ${prefix}resume, ${prefix}stop, ${prefix}skip, ${prefix}prev, ${prefix}vol <0-100>, ${prefix}np, ${prefix}autodj, ${prefix}eq <preset>, ${prefix}link`
      );
    }
  } catch (err: any) {
    logFn?.('error', `[${row.name}] Chat command error (${prefix}${cmd}): ${err.message}`);
  }
}

export async function connectMusicBotClient(
  botId: string,
  cfg: MusicBotConfig,
  logFn?: (level: 'info' | 'warn' | 'error', text: string) => void
): Promise<{ clid: string; identityString: string }> {
  return voiceClientManager.connectBotClient({
    botId,
    nickname: cfg.idleNickname || cfg.nickname || 'Jacob Music',
    serverAddress: cfg.serverAddress,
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
}

export async function runAutoDjTick(botId: string, cfg: MusicBotConfig): Promise<string> {
  const state = getMusicRuntimeState(botId, cfg);
  const connected = voiceClientManager.isConnected(botId);
  state.connectedToServer = connected;

  // Auto-Reconnect watchdog if bot should be connected
  if (!connected && cfg.shouldBeConnected && cfg.autoReconnect !== false) {
    const delayMs = Math.max(5, cfg.reconnectDelaySec ?? 10) * 1000;
    const now = Date.now();
    if (!state.lastReconnectAttemptMs || now - state.lastReconnectAttemptMs >= delayMs) {
      state.lastReconnectAttemptMs = now;
      try {
        const res = await connectMusicBotClient(botId, cfg);
        const nextCfg: MusicBotConfig = {
          ...cfg,
          teaspeakClientId: res.clid,
          identityString: res.identityString,
        };
        db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(JSON.stringify(nextCfg), botId);
        state.connectedToServer = true;
        return `Auto-reconnected normal client to channel #${cfg.channelId}`;
      } catch (err: any) {
        return `Reconnect failed: ${err.message}`;
      }
    }
  }

  if (!connected) {
    return 'Disconnected';
  }

  // Empty channel auto-pause & exact-spot auto-resume
  if (cfg.autoPauseWhenEmpty && cfg.channelId) {
    const activityMsg = await checkEmptyAndAutoPauseResume(botId, cfg);
    if (activityMsg) return activityMsg;
  }

  // Auto-DJ: start playing if active & idle
  if (state.autoDjActive && !state.isPlaying && !state.isPaused) {
    const srcMode = getEffectiveAutoDjSource(cfg);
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
  }

  return state.isPlaying
    ? `Playing: ${state.currentTrack?.title || 'Stream'}`
    : state.isPaused
    ? `Paused: ${state.currentTrack?.title || 'Stream'}`
    : 'Connected (Idle)';
}
