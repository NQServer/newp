import { db } from '../db/database';
import { teaSpeak } from '../teaspeak/connector';

export interface MusicBotConfig {
  teaspeakBotId?: string; // Client ID or Bot ID in TeaSpeak
  channelId: string;
  nickname: string;
  volume: number; // 0 - 100
  mode: 'voice' | 'whisper';
  autoDjEnabled: boolean;
  autoDjPlaylistId: string;
  autoPauseWhenEmpty: boolean;
  autoResumeOnJoin: boolean;
  chatCommandsEnabled: boolean;
  commandPrefix: string; // e.g. "!"
  shuffle: boolean;
  repeat: 'none' | 'one' | 'all';
}

export interface MusicRuntimeState {
  botId: string;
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
}

const runtimeStates = new Map<string, MusicRuntimeState>();

export function getMusicRuntimeState(botId: string, cfg: MusicBotConfig): MusicRuntimeState {
  if (!runtimeStates.has(botId)) {
    runtimeStates.set(botId, {
      botId,
      isPlaying: false,
      isPaused: false,
      currentTrack: null,
      queueIndex: 0,
      volume: cfg.volume ?? 50,
      mode: cfg.mode || 'voice',
      autoDjActive: Boolean(cfg.autoDjEnabled),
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
  const target = cfg.teaspeakBotId || cfg.channelId;

  if (!target) {
    throw new Error('MusicBot target (teaspeakBotId or channelId) is missing');
  }

  const useChannelChat = !cfg.teaspeakBotId;
  const cmd =
    track.source_type === 'youtube'
      ? `yt ${track.url}`
      : track.source_type === 'radio'
      ? `radio ${track.url}`
      : `play ${track.url}`;

  await teaSpeak.sendMusicBotCommand(target, cmd, useChannelChat);
  await teaSpeak.sendMusicBotCommand(target, `volume ${state.volume}`, useChannelChat).catch(() => {});

  state.isPlaying = true;
  state.isPaused = false;
  state.currentTrack = track;
}

export async function controlMusicBot(
  botId: string,
  cfg: MusicBotConfig,
  action: 'play' | 'pause' | 'stop' | 'next' | 'prev' | 'volume' | 'mode' | 'autodj',
  payload?: { volume?: number; mode?: 'voice' | 'whisper'; playlistId?: string; trackId?: string }
): Promise<MusicRuntimeState> {
  const state = getMusicRuntimeState(botId, cfg);
  const target = cfg.teaspeakBotId || cfg.channelId;
  const useChannelChat = !cfg.teaspeakBotId;

  if (action === 'volume' && typeof payload?.volume === 'number') {
    const vol = Math.max(0, Math.min(100, Math.round(payload.volume)));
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

  if (action === 'stop') {
    state.isPlaying = false;
    state.isPaused = false;
    if (target) {
      await teaSpeak.sendMusicBotCommand(target, 'stop', useChannelChat).catch(() => {});
    }
    return state;
  }

  if (action === 'autodj' || action === 'play' || action === 'next' || action === 'prev') {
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
  if (!cfg.autoDjEnabled) return 'Auto-DJ disabled';

  if (cfg.autoPauseWhenEmpty && cfg.channelId) {
    const clients = await teaSpeak.getClientList().catch(() => []);
    const humansInChannel = clients.filter(
      (c) => String(c.cid) === String(cfg.channelId) && c.client_type === '0'
    );

    if (humansInChannel.length === 0 && state.isPlaying && !state.isPaused) {
      await controlMusicBot(botId, cfg, 'pause');
      return 'Auto-paused (channel empty)';
    }

    if (humansInChannel.length > 0 && cfg.autoResumeOnJoin && state.isPaused) {
      await controlMusicBot(botId, cfg, 'pause');
      return 'Auto-resumed (listener joined)';
    }
  }

  if (!state.isPlaying && !state.isPaused) {
    await controlMusicBot(botId, cfg, 'autodj');
    return `Auto-DJ started: ${state.currentTrack?.title || 'Track'}`;
  }

  return `Playing: ${state.currentTrack?.title || 'Stream'}`;
}
