import { db } from '../db/database';
import { teaSpeak } from '../teaspeak/connector';

export interface MusicBotConfig {
  teaspeakBotId?: string;
  teaspeakClientId?: string;
  channelId: string;
  nickname: string;
  description?: string;
  volume: number;
  maxVolume?: number;
  audioQuality?: 'low' | 'medium' | 'high' | 'studio';
  mode: 'voice' | 'whisper';
  autoConnectOnStart?: boolean;
  autoDjEnabled: boolean;
  autoDjPlaylistId: string;
  autoDjRadioUrl?: string;
  autoPauseWhenEmpty: boolean;
  emptyPauseDelaySec?: number; // Wait N seconds before pausing when channel is empty
  autoResumeOnJoin: boolean;
  chatCommandsEnabled: boolean;
  commandPrefix: string;
  allowedGroupIds?: string[];
  shuffle: boolean;
  repeat: 'none' | 'one' | 'all';
  intervalSec?: number;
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
}

const runtimeStates = new Map<string, MusicRuntimeState>();

export function getMusicRuntimeState(botId: string, cfg: MusicBotConfig): MusicRuntimeState {
  if (!runtimeStates.has(botId)) {
    runtimeStates.set(botId, {
      botId,
      connectedToServer: Boolean(cfg.teaspeakClientId || cfg.teaspeakBotId),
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
  return runtimeStates.get(botId)!;
}

export function getAllMusicRuntimeStates(): MusicRuntimeState[] {
  return Array.from(runtimeStates.values());
}

export function getPlaylistTracks(playlistId: string) {
  return db
    .prepare('SELECT * FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC')
    .all(playlistId) as any[];
}

export async function playTrackOnTeaSpeak(
  botId: string,
  cfg: MusicBotConfig,
  track: { id: string; title: string; artist: string; url: string; source_type: string }
): Promise<void> {
  const state = getMusicRuntimeState(botId, cfg);
  const target = cfg.teaspeakClientId || cfg.teaspeakBotId || cfg.channelId;

  if (!target) {
    throw new Error('MusicBot target (teaspeakClientId or channelId) is missing');
  }

  const useChannelChat = !(cfg.teaspeakClientId || cfg.teaspeakBotId);
  const cmd =
    track.source_type === 'youtube'
      ? `yt ${track.url}`
      : track.source_type === 'radio'
      ? `radio ${track.url}`
      : `play ${track.url}`;

  await teaSpeak.sendMusicBotCommand(target, cmd, useChannelChat);
  const maxVol = cfg.maxVolume ?? 100;
  const vol = Math.min(maxVol, Math.max(0, state.volume));
  await teaSpeak.sendMusicBotCommand(target, `volume ${vol}`, useChannelChat).catch(() => {});

  state.isPlaying = true;
  state.isPaused = false;
  state.currentTrack = track;
}

export async function controlMusicBot(
  botId: string,
  cfg: MusicBotConfig,
  action: 'play' | 'pause' | 'resume' | 'stop' | 'next' | 'prev' | 'volume' | 'mode' | 'autodj' | 'radio',
  payload?: { volume?: number; mode?: 'voice' | 'whisper'; playlistId?: string; trackId?: string; url?: string; title?: string }
): Promise<MusicRuntimeState> {
  const state = getMusicRuntimeState(botId, cfg);
  const target = cfg.teaspeakClientId || cfg.teaspeakBotId || cfg.channelId;
  const useChannelChat = !(cfg.teaspeakClientId || cfg.teaspeakBotId);

  if (action === 'volume' && typeof payload?.volume === 'number') {
    const maxVol = cfg.maxVolume ?? 100;
    const vol = Math.max(0, Math.min(maxVol, Math.round(payload.volume)));
    state.volume = vol;
    if (target) {
      await teaSpeak.sendMusicBotCommand(target, `volume ${vol}`, useChannelChat).catch(() => {});
    }
    return state;
  }

  if (action === 'mode' && payload?.mode) {
    state.mode = payload.mode;
    if (target) {
      await teaSpeak.sendMusicBotCommand(target, `mode ${payload.mode}`, useChannelChat).catch(() => {});
    }
    return state;
  }

  if (action === 'pause') {
    state.isPaused = !state.isPaused;
    state.isPlaying = !state.isPaused;
    if (target) {
      await teaSpeak.sendMusicBotCommand(target, state.isPaused ? 'pause' : 'play', useChannelChat).catch(() => {});
    }
    return state;
  }

  if (action === 'resume') {
    if (state.isPaused && target) {
      await teaSpeak.sendMusicBotCommand(target, 'play', useChannelChat).catch(() => {});
      state.isPaused = false;
      state.isPlaying = true;
    }
    return state;
  }

  if (action === 'stop') {
    state.isPlaying = false;
    state.isPaused = false;
    if (target) {
      await teaSpeak.sendMusicBotCommand(target, 'stop', useChannelChat).catch(() => {});
    }
    return state;
  }

  if (action === 'radio' && payload?.url) {
    await playTrackOnTeaSpeak(botId, cfg, {
      id: 'radio_live',
      title: payload.title || 'Live Radio Stream',
      artist: 'Radio',
      url: payload.url,
      source_type: 'radio',
    });
    return state;
  }

  if (action === 'autodj' || action === 'play' || action === 'next' || action === 'prev') {
    if (action === 'autodj' && cfg.autoDjRadioUrl && !cfg.autoDjPlaylistId) {
      await playTrackOnTeaSpeak(botId, cfg, {
        id: 'autodj_radio',
        title: 'Auto-DJ Radio',
        artist: '',
        url: cfg.autoDjRadioUrl,
        source_type: 'radio',
      });
      state.autoDjActive = true;
      return state;
    }

    const playlistId = payload?.playlistId || cfg.autoDjPlaylistId || 'pl_autodj_default';
    const tracks = getPlaylistTracks(playlistId);
    if (tracks.length === 0) {
      throw new Error('Selected playlist has no tracks');
    }

    if (payload?.trackId) {
      const idx = tracks.findIndex((t) => t.id === payload.trackId);
      state.queueIndex = idx >= 0 ? idx : 0;
    } else if (action === 'next') {
      state.queueIndex = cfg.shuffle
        ? Math.floor(Math.random() * tracks.length)
        : (state.queueIndex + 1) % tracks.length;
    } else if (action === 'prev') {
      state.queueIndex = (state.queueIndex - 1 + tracks.length) % tracks.length;
    }

    const track = tracks[state.queueIndex] || tracks[0];
    if (action === 'autodj') state.autoDjActive = true;
    await playTrackOnTeaSpeak(botId, cfg, track);
    return state;
  }

  return state;
}

export async function runAutoDjTick(botId: string, cfg: MusicBotConfig): Promise<string> {
  const state = getMusicRuntimeState(botId, cfg);

  if (cfg.autoPauseWhenEmpty && cfg.channelId) {
    const clients = await teaSpeak.getClientList().catch(() => []);
    const humansInChannel = clients.filter(
      (c) => String(c.cid) === String(cfg.channelId) && c.client_type === '0'
    );

    if (humansInChannel.length === 0) {
      if (state.isPlaying && !state.isPaused) {
        if (!state.emptySinceMs) {
          state.emptySinceMs = Date.now();
        }
        const delayMs = Math.max(0, cfg.emptyPauseDelaySec ?? 15) * 1000;
        if (Date.now() - state.emptySinceMs >= delayMs) {
          await controlMusicBot(botId, cfg, 'pause');
          state.emptySinceMs = null;
          return `Auto-paused after ${cfg.emptyPauseDelaySec ?? 15}s empty channel`;
        }
      }
      return 'Channel empty (waiting delay)';
    } else {
      state.emptySinceMs = null;
      if (cfg.autoResumeOnJoin && state.isPaused) {
        await controlMusicBot(botId, cfg, 'resume');
        return 'Auto-resumed from exact spot (listener joined)';
      }
    }
  }

  if (cfg.autoDjEnabled && !state.isPlaying && !state.isPaused) {
    await controlMusicBot(botId, cfg, 'autodj');
    return `Auto-DJ started: ${state.currentTrack?.title || 'Track'}`;
  }

  return state.isPlaying ? `Playing: ${state.currentTrack?.title || 'Stream'}` : 'Idle';
}
