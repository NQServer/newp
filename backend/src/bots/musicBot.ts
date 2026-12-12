import { execFile } from 'child_process';
import { promisify } from 'util';
import { db } from '../db/database';
import { teaSpeak } from '../teaspeak/connector';

const execFileAsync = promisify(execFile);

export interface MusicBotConfig {
  teaspeakBotId?: string;
  teaspeakClientId?: string;
  shouldBeConnected?: boolean;
  channelId: string;
  nickname: string;
  idleNickname?: string;
  playingNameTemplate?: string; // e.g. "🎵 {name} | {track}"
  description?: string;
  volume: number;
  maxVolume?: number;
  audioQuality?: 'low' | 'medium' | 'high' | 'studio';
  mode: 'voice' | 'whisper';
  autoReconnect?: boolean;
  reconnectDelaySec?: number;
  resolveWithYtDlp?: boolean;
  autoDjEnabled: boolean;
  autoDjPlaylistId: string;
  autoDjRadioUrl?: string;
  autoPauseWhenEmpty: boolean;
  emptyPauseDelaySec?: number;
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
  lastReconnectAttemptMs?: number;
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
  // TeamSpeak / TeaSpeak client nickname limit is 30 chars
  return formatted.slice(0, 30);
}

async function syncBotNicknameOnServer(
  cfg: MusicBotConfig,
  trackTitle: string | null,
  status: 'playing' | 'paused' | 'stopped'
): Promise<void> {
  const clid = cfg.teaspeakClientId || cfg.teaspeakBotId;
  if (!clid) return;
  const nick = formatMusicBotNickname(cfg, trackTitle, status);
  const props: Record<string, string> = { client_nickname: nick };
  if (trackTitle) {
    props.client_description = `🎵 Now Playing: ${trackTitle} | Managed by Jacob Panel`;
  }
  await teaSpeak.editClient(clid, props).catch(() => {});
}

async function resolveWithYtDlp(url: string): Promise<{ title?: string; streamUrl?: string } | null> {
  try {
    const { stdout } = await execFileAsync(
      'yt-dlp',
      ['--no-playlist', '--dump-single-json', '-f', 'bestaudio/best', '--no-warnings', url],
      { timeout: 10000 }
    );
    const info = JSON.parse(stdout);
    return {
      title: info.title || undefined,
      streamUrl: info.url || undefined,
    };
  } catch {
    return null;
  }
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

  let resolvedTitle = track.title;
  let playUrl = track.url;
  let cmdType = track.source_type;

  if (cfg.resolveWithYtDlp !== false && track.source_type === 'youtube') {
    const resolved = await resolveWithYtDlp(track.url);
    if (resolved?.title) resolvedTitle = resolved.title;
    if (resolved?.streamUrl) {
      playUrl = resolved.streamUrl;
      cmdType = 'direct';
    }
  }

  const useChannelChat = !(cfg.teaspeakClientId || cfg.teaspeakBotId);
  const cmd =
    cmdType === 'youtube'
      ? `yt ${playUrl}`
      : cmdType === 'radio'
      ? `radio ${playUrl}`
      : `play ${playUrl}`;

  await teaSpeak.sendMusicBotCommand(target, cmd, useChannelChat);
  const maxVol = cfg.maxVolume ?? 100;
  const vol = Math.min(maxVol, Math.max(0, state.volume));
  await teaSpeak.sendMusicBotCommand(target, `volume ${vol}`, useChannelChat).catch(() => {});

  state.isPlaying = true;
  state.isPaused = false;
  state.currentTrack = { ...track, title: resolvedTitle };

  await syncBotNicknameOnServer(cfg, resolvedTitle, 'playing');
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
    await syncBotNicknameOnServer(
      cfg,
      state.currentTrack?.title || null,
      state.isPaused ? 'paused' : 'playing'
    );
    return state;
  }

  if (action === 'resume') {
    if (state.isPaused && target) {
      await teaSpeak.sendMusicBotCommand(target, 'play', useChannelChat).catch(() => {});
      state.isPaused = false;
      state.isPlaying = true;
      await syncBotNicknameOnServer(cfg, state.currentTrack?.title || null, 'playing');
    }
    return state;
  }

  if (action === 'stop') {
    state.isPlaying = false;
    state.isPaused = false;
    if (target) {
      await teaSpeak.sendMusicBotCommand(target, 'stop', useChannelChat).catch(() => {});
    }
    await syncBotNicknameOnServer(cfg, null, 'stopped');
    return state;
  }

  if (action === 'radio' && payload?.url) {
    await playTrackOnTeaSpeak(botId, cfg, {
      id: 'radio_live',
      title: payload.title || 'Live Radio',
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
  const clients = await teaSpeak.getClientList().catch(() => []);

  // Auto-Reconnect Watchdog
  if (cfg.autoReconnect && cfg.shouldBeConnected) {
    const clid = cfg.teaspeakClientId || cfg.teaspeakBotId;
    const isStillOnline = clid ? clients.some((c) => String(c.clid) === String(clid)) : false;
    state.connectedToServer = isStillOnline;

    if (!isStillOnline) {
      const delayMs = Math.max(5, cfg.reconnectDelaySec ?? 10) * 1000;
      if (!state.lastReconnectAttemptMs || Date.now() - state.lastReconnectAttemptMs >= delayMs) {
        state.lastReconnectAttemptMs = Date.now();
        const spawned = await teaSpeak.spawnAndConfigureMusicBot({
          channelId: cfg.channelId,
          nickname: cfg.idleNickname || cfg.nickname,
          description: cfg.description || 'TeaManager MusicBot',
          volume: state.volume,
          mode: state.mode,
        });
        const nextCfg: MusicBotConfig = {
          ...cfg,
          teaspeakBotId: spawned.botId,
          teaspeakClientId: spawned.clid,
          shouldBeConnected: true,
        };
        db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(JSON.stringify(nextCfg), botId);
        state.connectedToServer = true;
        if (state.currentTrack && state.isPlaying) {
          await playTrackOnTeaSpeak(botId, nextCfg, state.currentTrack).catch(() => {});
        }
        return `Auto-reconnected to TeaSpeak as #${spawned.clid}`;
      }
    }
  }

  if (cfg.autoPauseWhenEmpty && cfg.channelId) {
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
