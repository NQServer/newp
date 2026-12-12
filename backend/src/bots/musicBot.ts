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
  track: { id: string; title: string; artist: string; url: string; source_type: string }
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
    await playTrackOnTeaSpeak(botId, nextCfg, state.currentTrack).catch(() => {});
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
      await syncBotNicknameOnServer(botId, cfg, state.currentTrack?.title || null, 'paused');
      break;
    }

    case 'resume': {
      voiceClientManager.resumeAudio(botId);
      state.isPaused = false;
      state.isPlaying = true;
      state.emptySinceMs = null;
      await syncBotNicknameOnServer(botId, cfg, state.currentTrack?.title || null, 'playing');
      break;
    }

    case 'stop': {
      voiceClientManager.stopAudio(botId);
      state.isPlaying = false;
      state.isPaused = false;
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
      if (state.isPlaying && state.currentTrack) {
        await playTrackOnTeaSpeak(botId, cfg, state.currentTrack);
      }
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

async function getHumanListenerCount(botId: string, cfg: MusicBotConfig): Promise<number | null> {
  if (!cfg.channelId) return null;
  const direct = await voiceClientManager.getChannelListenersCount(botId, cfg.channelId);
  if (direct !== null) return direct;

  try {
    const clients = await teaSpeak.getClientList();
    const botClids = voiceClientManager.getConnectedClids();
    const myClid = voiceClientManager.getSession(botId)?.clid || cfg.teaspeakClientId || '';
    return clients.filter((c) => {
      if (String(c.cid) !== String(cfg.channelId)) return false;
      if (c.client_type !== '0') return false;
      const clid = String(c.clid || '');
      if (clid && (clid === String(myClid) || botClids.has(clid))) return false;
      return true;
    }).length;
  } catch {
    return null;
  }
}

export async function checkEmptyAndAutoPauseResume(
  botId: string,
  cfg: MusicBotConfig
): Promise<string | null> {
  if (!cfg.autoPauseWhenEmpty || !cfg.channelId) return null;
  if (!voiceClientManager.isConnected(botId)) return null;

  const state = getMusicRuntimeState(botId, cfg);
  const listeners = await getHumanListenerCount(botId, cfg);
  if (listeners === null) return null;

  const pauseDelayMs = Math.max(3, cfg.emptyPauseDelaySec ?? 15) * 1000;

  if (listeners === 0) {
    if (state.isPlaying && !state.isPaused) {
      if (state.emptySinceMs === null) {
        state.emptySinceMs = Date.now();
      } else if (Date.now() - state.emptySinceMs >= pauseDelayMs) {
        await controlMusicBot(botId, cfg, 'pause');
        return 'Auto-paused (channel empty)';
      }
    }
  } else if (listeners > 0) {
    state.emptySinceMs = null;
    if (state.isPaused && cfg.autoResumeOnJoin) {
      await controlMusicBot(botId, cfg, 'resume');
      return 'Auto-resumed (listener joined)';
    }
  }
  return null;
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
        const res = await voiceClientManager.connectBotClient({
          botId,
          nickname: cfg.idleNickname || cfg.nickname || 'Jacob Music',
          serverAddress: cfg.serverAddress,
          channelId: cfg.channelId,
          channelPassword: cfg.channelPassword,
          serverPassword: cfg.serverPassword,
          securityLevel: cfg.securityLevel,
          identityString: cfg.identityString,
        });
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
