import React, { useEffect, useState } from 'react';
import {
  Disc3,
  Plus,
  Play,
  Pause,
  Square,
  SkipForward,
  SkipBack,
  Volume2,
  Sliders,
  Trash2,
  Plug,
  Unplug,
  X,
  Save,
  Link2,
  Copy,
  Check,
  Sparkles,
  AudioWaveform,
  Settings2,
} from 'lucide-react';
import { api } from '../lib/api';
import { Lang } from '../i18n/translations';

interface MusicBotsPageProps {
  lang?: Lang;
  bots: any[];
  channels: any[];
  onRefresh: () => void;
  onToggleBot?: (bot: any) => void;
}

const NAME_PRESETS = [
  { label: '🎵 {name} | {track}', value: '🎵 {name} | {track}' },
  { label: '🎧 {name} ❖ {track}', value: '🎧 {name} ❖ {track}' },
  { label: '▶ {track} — {name}', value: '▶ {track} — {name}' },
  { label: '[{status}] {name} • {track}', value: '[{status}] {name} • {track}' },
];

const EQ_PRESET_VALUES: Record<string, [number, number, number, number, number]> = {
  flat: [0, 0, 0, 0, 0],
  bass_boost: [7, 4, 0, -1, 1],
  vocal: [-2, 0, 4, 5, 2],
  pop: [-1, 2, 4, 2, -1],
  rock: [5, 2, -1, 3, 5],
  electronic: [6, 3, -1, 2, 5],
  treble_boost: [0, 0, 1, 4, 7],
  soft: [2, 1, 0, -2, -3],
};

export const MusicBotsPage: React.FC<MusicBotsPageProps> = ({
  lang = 'en',
  bots,
  channels,
  onRefresh,
}) => {
  const isFa = lang === 'fa';
  const musicBots = bots.filter((b) => b.type === 'music');
  const [states, setStates] = useState<any[]>([]);
  const [playlists, setPlaylists] = useState<any[]>([]);
  const [radios, setRadios] = useState<any[]>([]);
  const [audioFiles, setAudioFiles] = useState<any[]>([]);

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newServerAddress, setNewServerAddress] = useState('');
  const [newChannelId, setNewChannelId] = useState(channels[0]?.cid || '1');

  const [editingBot, setEditingBot] = useState<any | null>(null);
  const [editName, setEditName] = useState('');
  const [editCfg, setEditCfg] = useState<any>({});
  const [settingsTab, setSettingsTab] = useState<'general' | 'audio' | 'userpanel'>('general');

  const [autoDjBot, setAutoDjBot] = useState<any | null>(null);
  const [autoDjCfg, setAutoDjCfg] = useState<any>({});

  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [quickUrls, setQuickUrls] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadData = async () => {
    const [st, pl, rd, au, sp] = await Promise.all([
      api('/music/states').catch(() => ({ states: [] })),
      api('/music/playlists').catch(() => ({ playlists: [] })),
      api('/music/radios').catch(() => ({ radios: [] })),
      api('/music/audio').catch(() => ({ files: [] })),
      api('/settings/server-profile').catch(() => ({ profile: null })),
    ]);
    setStates(st.states || []);
    setPlaylists(pl.playlists || []);
    setRadios(rd.radios || []);
    setAudioFiles(au.files || []);
    if (sp?.profile?.host && !newServerAddress) {
      setNewServerAddress(`${sp.profile.host}:${sp.profile.voicePort || 9987}`);
    }
  };

  useEffect(() => {
    loadData();
  }, [bots]);

  const createMusicBot = async (e: React.FormEvent) => {
    e.preventDefault();
    await api('/bots', {
      method: 'POST',
      body: JSON.stringify({
        name: newName || 'Jacob Music',
        type: 'music',
        enabled: false,
        config: {
          serverAddress: newServerAddress.trim(),
          channelId: newChannelId || channels[0]?.cid || '1',
          nickname: newName || 'Jacob Music',
          idleNickname: newName || 'Jacob Music',
          playingNameTemplate: '🎵 {name} | {track}',
          description: 'Jacob Panel MusicBot',
          volume: 50,
          maxVolume: 100,
          audioQuality: 'high',
          eqPreset: 'flat',
          eqBass: 0,
          eqLowMid: 0,
          eqMid: 0,
          eqHighMid: 0,
          eqTreble: 0,
          loudnorm: true,
          mode: 'voice',
          autoReconnect: true,
          reconnectDelaySec: 10,
          resolveWithYtDlp: true,
          autoDjEnabled: true,
          autoDjSource: 'playlist',
          autoDjPlaylistId: 'pl_autodj_default',
          autoDjRadioUrl: '',
          autoDjLocalFileUrl: '',
          autoDjLocalFileName: '',
          autoPauseWhenEmpty: true,
          emptyPauseDelaySec: 15,
          autoResumeOnJoin: true,
          resumeDelaySec: 1,
          pauseWhenAllMuted: false,
          autoStopAfterPausedMin: 0,
          resumeFromExactPosition: true,
          prebufferFrames: 8,
          chatCommandsEnabled: true,
          commandPrefix: '!',
          shuffle: true,
          repeat: 'all',
          intervalSec: 5,
        },
      }),
    });
    setNewName('');
    setShowCreate(false);
    onRefresh();
  };

  const toggleConnection = async (bot: any, isConnected: boolean) => {
    setBusyId(bot.id);
    setErrorMsg('');
    try {
      await api(`/music/${bot.id}/${isConnected ? 'disconnect' : 'spawn'}`, { method: 'POST' });
      onRefresh();
      loadData();
    } catch (err: any) {
      setErrorMsg(`${isFa ? 'خطا در اتصال/قطع اتصال' : 'Connection error'} (${bot.name}): ${err.message}`);
      onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const sendControl = async (botId: string, action: string, payload?: any) => {
    setErrorMsg('');
    try {
      await api(`/music/${botId}/control`, {
        method: 'POST',
        body: JSON.stringify({ action, payload }),
      });
      if (action !== 'volume') {
        loadData();
      }
    } catch (err: any) {
      setErrorMsg(`${isFa ? 'خطا در کنترل' : 'Control error'} (${action}): ${err.message}`);
    }
  };

  const quickAssignPlaylist = async (bot: any, playlistId: string) => {
    await api(`/bots/${bot.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        config: {
          ...bot.config,
          autoDjSource: playlistId ? 'playlist' : bot.config?.autoDjSource || 'playlist',
          autoDjPlaylistId: playlistId,
          ...(playlistId ? { autoDjRadioUrl: '', autoDjLocalFileUrl: '', autoDjLocalFileName: '' } : {}),
        },
      }),
    });
    onRefresh();
  };

  const saveSettings = async () => {
    if (!editingBot) return;
    await api(`/bots/${editingBot.id}`, {
      method: 'PUT',
      body: JSON.stringify({ name: editName, config: editCfg }),
    });
    setEditingBot(null);
    onRefresh();
    loadData();
  };

  const saveAutoDj = async () => {
    if (!autoDjBot) return;
    const src = autoDjCfg.autoDjSource || 'playlist';
    const normalizedCfg = {
      ...autoDjBot.config,
      ...autoDjCfg,
      autoDjSource: src,
      autoDjPlaylistId: src === 'playlist' ? (autoDjCfg.autoDjPlaylistId || '') : '',
      autoDjRadioUrl: src === 'radio' ? (autoDjCfg.autoDjRadioUrl || '') : '',
      autoDjLocalFileUrl: src === 'local' ? (autoDjCfg.autoDjLocalFileUrl || '') : '',
      autoDjLocalFileName: src === 'local' ? (autoDjCfg.autoDjLocalFileName || '') : '',
      repeat: src === 'local' ? 'one' : (autoDjCfg.repeat || 'all'),
    };
    await api(`/bots/${autoDjBot.id}`, {
      method: 'PUT',
      body: JSON.stringify({ config: normalizedCfg }),
    });
    setAutoDjBot(null);
    onRefresh();
    loadData();
  };

  const deleteBot = async (id: string) => {
    await api(`/bots/${id}`, { method: 'DELETE' });
    onRefresh();
  };

  const applyEqPreset = (preset: string) => {
    const vals = EQ_PRESET_VALUES[preset] || [0, 0, 0, 0, 0];
    setEditCfg({
      ...editCfg,
      eqPreset: preset,
      eqBass: vals[0],
      eqLowMid: vals[1],
      eqMid: vals[2],
      eqHighMid: vals[3],
      eqTreble: vals[4],
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold text-white">
            {isFa ? 'موزیک‌بات‌های اختصاصی (کلاینت مستقل)' : 'MusicBots (Standalone Voice Clients)'}
          </h3>
          <p className="text-xs text-slate-400">
            {isFa
              ? 'اتصال مستقل با آیدنتیتی ثابت، اکولایزر ۵ بانده، مدیریت Auto-DJ و لینک پنل کاربری.'
              : 'Independent voice clients with persistent identity, 5-band equalizer, live Auto-DJ modal, and per-bot user links.'}
          </p>
        </div>
        <button onClick={() => setShowCreate(!showCreate)} className="btn-primary text-sm flex items-center gap-2">
          <Plus className="w-4 h-4" />
          {isFa ? 'ساخت موزیک‌بات جدید' : 'Create MusicBot'}
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg('')} className="text-rose-300 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showCreate && (
        <form onSubmit={createMusicBot} className="glass-card rounded-2xl p-5 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              {isFa ? 'نام بات در سرور (Nickname)' : 'Bot Nickname'}
            </label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={isFa ? 'مثال: Jacob Music' : 'e.g. Jacob Music'}
              className="glass-input w-full"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              {isFa ? 'آدرس سرور و پورت ویس' : 'Server Address & Voice Port'}
            </label>
            <input
              type="text"
              value={newServerAddress}
              onChange={(e) => setNewServerAddress(e.target.value)}
              placeholder="92.114.50.45:9988"
              className="glass-input w-full font-mono text-xs"
              dir="ltr"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              {isFa ? 'چنل اتصال بات' : 'Target Channel'}
            </label>
            <select
              value={newChannelId}
              onChange={(e) => setNewChannelId(e.target.value)}
              className="glass-input w-full"
            >
              {channels.map((c) => (
                <option key={c.cid} value={c.cid}>#{c.cid} — {c.channel_name}</option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <button type="submit" className="btn-primary flex-1 text-sm">
              {isFa ? 'ساخت بات' : 'Create'}
            </button>
            <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary text-sm">
              {isFa ? 'انصراف' : 'Cancel'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {musicBots.map((bot) => {
          const st = states.find((s) => s.botId === bot.id) || {
            volume: bot.config?.volume ?? 50,
            mode: bot.config?.mode || 'voice',
            isPlaying: false,
            isPaused: false,
            currentTrack: null,
            connectedToServer: false,
          };
          const isConnectedClient = Boolean(st.connectedToServer || bot.config?.teaspeakClientId);
          const autoDjOn = Boolean(bot.config?.autoDjEnabled);

          return (
            <div key={bot.id} className="glass-card rounded-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      isConnectedClient ? 'bg-emerald-500/20 text-emerald-300' : 'bg-violet-500/20 text-violet-300'
                    }`}
                  >
                    <Disc3 className={`w-6 h-6 ${st.isPlaying ? 'animate-spin' : ''}`} />
                  </div>
                  <div className="min-w-0">
                    <h4 className="font-semibold text-white truncate">{bot.name}</h4>
                    <p className="text-xs text-slate-400 truncate">
                      {isConnectedClient
                        ? `${isFa ? 'متصل به' : 'Connected to'} ${bot.config?.serverAddress || 'server'} • #${bot.config?.channelId}`
                        : `${isFa ? 'آماده اتصال به' : 'Ready for'} ${bot.config?.serverAddress || 'server profile'} • #${bot.config?.channelId || '?'}`}
                    </p>
                    {bot.config?.userPanelEnabled && (
                      <button
                        type="button"
                        onClick={() => {
                          const slug = (bot.config?.userPanelSlug || bot.id).trim();
                          const url = `${window.location.origin}/player/${encodeURIComponent(slug)}`;
                          navigator.clipboard?.writeText(url);
                          setCopiedId(bot.id);
                          setTimeout(() => setCopiedId(null), 2000);
                        }}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200"
                      >
                        {copiedId === bot.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Link2 className="w-3 h-3" />}
                        {copiedId === bot.id
                          ? isFa ? 'لینک پنل کپی شد!' : 'Player link copied!'
                          : `/player/${bot.config?.userPanelSlug || bot.id}`}
                      </button>
                    )}
                    {bot.last_error && (
                      <p className="text-[11px] text-rose-400 mt-0.5 truncate max-w-[260px]" title={bot.last_error}>
                        {isFa ? 'خطا:' : 'Error:'} {bot.last_error}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => toggleConnection(bot, isConnectedClient)}
                    disabled={busyId === bot.id}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition ${
                      isConnectedClient
                        ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 border-rose-500/30'
                        : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border-emerald-500/30'
                    }`}
                  >
                    {isConnectedClient ? <Unplug className="w-3.5 h-3.5" /> : <Plug className="w-3.5 h-3.5" />}
                    {busyId === bot.id
                      ? isFa ? 'صبر کنید...' : 'Wait...'
                      : isConnectedClient
                      ? isFa ? 'قطع اتصال' : 'Disconnect'
                      : isFa ? 'اتصال' : 'Connect'}
                  </button>

                  <button
                    onClick={() => {
                      setAutoDjBot(bot);
                      const detectedSource =
                        bot.config?.autoDjSource ||
                        (bot.config?.autoDjLocalFileUrl
                          ? 'local'
                          : !bot.config?.autoDjPlaylistId && bot.config?.autoDjRadioUrl
                          ? 'radio'
                          : 'playlist');
                      setAutoDjCfg({
                        autoDjEnabled: Boolean(bot.config?.autoDjEnabled),
                        autoDjSource: detectedSource,
                        autoDjPlaylistId: bot.config?.autoDjPlaylistId || '',
                        autoDjRadioUrl: bot.config?.autoDjRadioUrl || '',
                        autoDjLocalFileUrl: bot.config?.autoDjLocalFileUrl || '',
                        autoDjLocalFileName: bot.config?.autoDjLocalFileName || '',
                        shuffle: bot.config?.shuffle ?? true,
                        repeat: bot.config?.repeat || 'all',
                        autoPauseWhenEmpty: bot.config?.autoPauseWhenEmpty ?? true,
                        emptyPauseDelaySec: bot.config?.emptyPauseDelaySec ?? 15,
                        autoResumeOnJoin: bot.config?.autoResumeOnJoin ?? true,
                        resumeDelaySec: bot.config?.resumeDelaySec ?? 1,
                        pauseWhenAllMuted: bot.config?.pauseWhenAllMuted ?? false,
                        autoStopAfterPausedMin: bot.config?.autoStopAfterPausedMin ?? 0,
                        resumeFromExactPosition: bot.config?.resumeFromExactPosition ?? true,
                        prebufferFrames: bot.config?.prebufferFrames ?? 8,
                      });
                    }}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition ${
                      autoDjOn
                        ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/25'
                        : 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-slate-200'
                    }`}
                    title={isFa ? 'تنظیمات Auto-DJ' : 'Auto-DJ Settings'}
                  >
                    <span className={`w-2 h-2 rounded-full ${autoDjOn ? 'bg-cyan-400' : 'bg-slate-500'}`} />
                    Auto-DJ
                  </button>
                </div>
              </div>

              {/* Now Playing & Playlist */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800/80 text-xs flex items-center">
                  <span className="text-slate-300 truncate">
                    {st.currentTrack
                      ? `🎵 ${st.currentTrack.title}`
                      : isFa ? '⏹️ در انتظار پخش' : '⏹️ Idle'}
                  </span>
                </div>
                <select
                  value={bot.config?.autoDjPlaylistId || ''}
                  onChange={(e) => quickAssignPlaylist(bot, e.target.value)}
                  className="glass-input py-2 text-xs"
                >
                  <option value="">{isFa ? 'انتخاب پلی‌لیست...' : 'Select playlist...'}</option>
                  {playlists.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>

              {/* Direct URL Play */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={quickUrls[bot.id] || ''}
                  onChange={(e) => setQuickUrls({ ...quickUrls, [bot.id]: e.target.value })}
                  placeholder={isFa ? 'لینک مستقیم YouTube / Radio / MP3...' : 'Direct YouTube / Radio / MP3 URL...'}
                  className="glass-input flex-1 py-1.5 text-xs"
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={() => {
                    const u = (quickUrls[bot.id] || '').trim();
                    if (!u) return;
                    sendControl(bot.id, 'play', { url: u });
                    setQuickUrls({ ...quickUrls, [bot.id]: '' });
                  }}
                  className="btn-primary px-3 py-1.5 text-xs"
                >
                  {isFa ? 'پخش لینک' : 'Play URL'}
                </button>
              </div>

              {/* Controls Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/70">
                <div className="flex items-center gap-1.5">
                  <button onClick={() => sendControl(bot.id, 'prev')} className="btn-secondary p-2" title={isFa ? 'قبلی' : 'Prev'}>
                    <SkipBack className="w-4 h-4" />
                  </button>
                  {st.isPlaying ? (
                    <button onClick={() => sendControl(bot.id, 'pause')} className="btn-primary p-2" title={isFa ? 'توقف موقت' : 'Pause'}>
                      <Pause className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      onClick={() => sendControl(bot.id, st.isPaused ? 'resume' : 'play')}
                      className="btn-primary p-2"
                      title={st.isPaused ? (isFa ? 'ادامه' : 'Resume') : isFa ? 'پخش' : 'Play'}
                    >
                      <Play className="w-4 h-4" />
                    </button>
                  )}
                  <button onClick={() => sendControl(bot.id, 'stop')} className="btn-secondary p-2" title={isFa ? 'توقف کامل' : 'Stop'}>
                    <Square className="w-4 h-4" />
                  </button>
                  <button onClick={() => sendControl(bot.id, 'next')} className="btn-secondary p-2" title={isFa ? 'بعدی' : 'Next'}>
                    <SkipForward className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <Volume2 className="w-4 h-4 text-slate-400" />
                  <input
                    type="range"
                    min={0}
                    max={bot.config?.maxVolume ?? 100}
                    value={st.volume ?? bot.config?.volume ?? 50}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setStates((prev) => prev.map((s) => (s.botId === bot.id ? { ...s, volume: v } : s)));
                      sendControl(bot.id, 'volume', { volume: v });
                    }}
                    className="w-24 accent-cyan-400"
                  />
                  <span className="text-xs text-slate-300 w-8">{st.volume ?? bot.config?.volume ?? 50}%</span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      setEditingBot(bot);
                      setEditName(bot.name);
                      setEditCfg({ ...bot.config });
                      setSettingsTab('general');
                    }}
                    className="btn-secondary px-2.5 py-1.5 text-xs flex items-center gap-1"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    {isFa ? 'تنظیمات و اکولایزر' : 'Settings & EQ'}
                  </button>
                  <button onClick={() => deleteBot(bot.id)} className="btn-danger p-2" title={isFa ? 'حذف' : 'Delete'}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Dedicated Auto-DJ Settings Modal */}
      {autoDjBot && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card rounded-3xl w-full max-w-lg p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-cyan-400" />
                <h3 className="font-bold text-white">
                  {isFa ? `تنظیمات Auto-DJ: ${autoDjBot.name}` : `Auto-DJ Settings: ${autoDjBot.name}`}
                </h3>
              </div>
              <button onClick={() => setAutoDjBot(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/70 border border-slate-800 cursor-pointer">
                <span className="font-semibold text-white">
                  {isFa ? 'فعال‌سازی Auto-DJ (پخش خودکار)' : 'Enable Auto-DJ'}
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(autoDjCfg.autoDjEnabled)}
                  onChange={(e) => setAutoDjCfg({ ...autoDjCfg, autoDjEnabled: e.target.checked })}
                  className="w-4 h-4 accent-cyan-400"
                />
              </label>

              <div>
                <label className="block text-slate-400 mb-1.5">
                  {isFa ? 'منبع پخش خودکار (فقط یک مورد فعال)' : 'Auto-DJ Source (Mutually Exclusive)'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'playlist', label: isFa ? 'پلی‌لیست' : 'Playlist' },
                    { id: 'radio', label: isFa ? 'فقط رادیو' : 'Radio Only' },
                    { id: 'local', label: isFa ? 'تک‌فایل لوکال' : 'Local File' },
                  ].map((opt) => {
                    const active = (autoDjCfg.autoDjSource || 'playlist') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          if (opt.id === 'playlist') {
                            setAutoDjCfg({
                              ...autoDjCfg,
                              autoDjSource: 'playlist',
                              autoDjPlaylistId: autoDjCfg.autoDjPlaylistId || playlists[0]?.id || '',
                              autoDjRadioUrl: '',
                              autoDjLocalFileUrl: '',
                              autoDjLocalFileName: '',
                            });
                          } else if (opt.id === 'radio') {
                            setAutoDjCfg({
                              ...autoDjCfg,
                              autoDjSource: 'radio',
                              autoDjPlaylistId: '',
                              autoDjLocalFileUrl: '',
                              autoDjLocalFileName: '',
                            });
                          } else {
                            setAutoDjCfg({
                              ...autoDjCfg,
                              autoDjSource: 'local',
                              autoDjPlaylistId: '',
                              autoDjRadioUrl: '',
                              repeat: 'one',
                            });
                          }
                        }}
                        className={`px-3 py-2 rounded-xl font-medium border transition ${
                          active
                            ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                            : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(autoDjCfg.autoDjSource || 'playlist') === 'playlist' && (
                  <>
                    <div className="sm:col-span-2">
                      <label className="block text-slate-400 mb-1">{isFa ? 'انتخاب پلی‌لیست' : 'Select Playlist'}</label>
                      <select
                        value={autoDjCfg.autoDjPlaylistId || ''}
                        onChange={(e) => setAutoDjCfg({ ...autoDjCfg, autoDjPlaylistId: e.target.value })}
                        className="glass-input w-full"
                      >
                        <option value="">{isFa ? 'انتخاب پلی‌لیست...' : 'Select playlist...'}</option>
                        {playlists.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-slate-400 mb-1">{isFa ? 'حالت تکرار (Repeat)' : 'Repeat Mode'}</label>
                      <select
                        value={autoDjCfg.repeat || 'all'}
                        onChange={(e) => setAutoDjCfg({ ...autoDjCfg, repeat: e.target.value })}
                        className="glass-input w-full"
                      >
                        <option value="all">{isFa ? 'تکرار کل لیست (All)' : 'Repeat All'}</option>
                        <option value="one">{isFa ? 'تکرار یک ترک (One)' : 'Repeat One'}</option>
                        <option value="none">{isFa ? 'بدون تکرار (None)' : 'No Repeat'}</option>
                      </select>
                    </div>
                  </>
                )}

                {autoDjCfg.autoDjSource === 'radio' && (
                  <div className="sm:col-span-2">
                    <label className="block text-slate-400 mb-1">{isFa ? 'انتخاب ایستگاه رادیو' : 'Select Radio Station'}</label>
                    <select
                      value={autoDjCfg.autoDjRadioUrl || ''}
                      onChange={(e) => setAutoDjCfg({ ...autoDjCfg, autoDjRadioUrl: e.target.value })}
                      className="glass-input w-full"
                    >
                      <option value="">{isFa ? 'انتخاب ایستگاه رادیو...' : 'Select radio station...'}</option>
                      {radios.map((r) => (
                        <option key={r.id} value={r.url}>{r.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                {autoDjCfg.autoDjSource === 'local' && (
                  <div className="sm:col-span-2">
                    <label className="block text-slate-400 mb-1">
                      {isFa ? 'انتخاب فایل لوکال (پخش و تکرار مداوم)' : 'Select Local File (Continuous Repeat)'}
                    </label>
                    <select
                      value={autoDjCfg.autoDjLocalFileUrl || ''}
                      onChange={(e) => {
                        const f = audioFiles.find((x) => `/api/music/stream/${x.filename}` === e.target.value);
                        setAutoDjCfg({
                          ...autoDjCfg,
                          autoDjLocalFileUrl: e.target.value,
                          autoDjLocalFileName: f ? f.original_name : '',
                        });
                      }}
                      className="glass-input w-full"
                    >
                      <option value="">{isFa ? 'انتخاب فایل صوتی آپلود شده...' : 'Select uploaded audio file...'}</option>
                      {audioFiles.map((f) => (
                        <option key={f.id} value={`/api/music/stream/${f.filename}`}>
                          {f.original_name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-slate-400 mb-1">
                    {isFa ? 'تاخیر توقف در چنل خالی (ثانیه)' : 'Empty Pause Delay (sec)'}
                  </label>
                  <input
                    type="number"
                    min={3}
                    value={autoDjCfg.emptyPauseDelaySec ?? 15}
                    onChange={(e) => setAutoDjCfg({ ...autoDjCfg, emptyPauseDelaySec: Number(e.target.value) })}
                    className="glass-input w-full"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">
                    {isFa ? 'تاخیر ادامه پخش هنگام ورود (ثانیه)' : 'Resume Delay on Join (sec)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={autoDjCfg.resumeDelaySec ?? 1}
                    onChange={(e) => setAutoDjCfg({ ...autoDjCfg, resumeDelaySec: Number(e.target.value) })}
                    className="glass-input w-full"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">
                    {isFa ? 'توقف کامل بعد از مکث (دقیقه، ۰=غیرفعال)' : 'Auto-Stop After Paused (min, 0=off)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={autoDjCfg.autoStopAfterPausedMin ?? 0}
                    onChange={(e) => setAutoDjCfg({ ...autoDjCfg, autoStopAfterPausedMin: Number(e.target.value) })}
                    className="glass-input w-full"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">
                    {isFa ? 'بافر ضدلگ (فریم ۲۰ms، پیش‌فرض ۸)' : 'Jitter Pre-Buffer (4-25 frames)'}
                  </label>
                  <input
                    type="number"
                    min={4}
                    max={25}
                    value={autoDjCfg.prebufferFrames ?? 8}
                    onChange={(e) => setAutoDjCfg({ ...autoDjCfg, prebufferFrames: Number(e.target.value) })}
                    className="glass-input w-full"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-1 text-slate-300">
                {(autoDjCfg.autoDjSource || 'playlist') === 'playlist' && (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(autoDjCfg.shuffle)}
                      onChange={(e) => setAutoDjCfg({ ...autoDjCfg, shuffle: e.target.checked })}
                    />
                    {isFa ? 'پخش تصادفی (Shuffle)' : 'Shuffle playback'}
                  </label>
                )}
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(autoDjCfg.autoPauseWhenEmpty)}
                    onChange={(e) => setAutoDjCfg({ ...autoDjCfg, autoPauseWhenEmpty: e.target.checked })}
                  />
                  {isFa ? 'توقف خودکار هنگام خالی بودن چنل' : 'Auto-pause when channel is empty'}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(autoDjCfg.pauseWhenAllMuted)}
                    onChange={(e) => setAutoDjCfg({ ...autoDjCfg, pauseWhenAllMuted: e.target.checked })}
                  />
                  {isFa ? 'توقف خودکار وقتی همه شنونده‌ها میوت (Output Muted) هستند' : 'Auto-pause when all listeners are output-muted'}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(autoDjCfg.autoResumeOnJoin)}
                    onChange={(e) => setAutoDjCfg({ ...autoDjCfg, autoResumeOnJoin: e.target.checked })}
                  />
                  {isFa ? 'ادامه خودکار با ورود کاربر به چنل' : 'Auto-resume when a listener joins'}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={autoDjCfg.resumeFromExactPosition ?? true}
                    onChange={(e) => setAutoDjCfg({ ...autoDjCfg, resumeFromExactPosition: e.target.checked })}
                  />
                  {isFa ? 'ادامه از ثانیه دقیق توقف (در صورت قطع موقت استریم)' : 'Resume from exact paused position'}
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
              <button onClick={() => setAutoDjBot(null)} className="btn-secondary text-sm">
                {isFa ? 'انصراف' : 'Cancel'}
              </button>
              <button onClick={saveAutoDj} className="btn-primary text-sm flex items-center gap-1.5">
                <Save className="w-4 h-4" />
                {isFa ? 'اعمال فوری بدون قطع اتصال' : 'Apply Live'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Settings & Equalizer Modal */}
      {editingBot && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card rounded-3xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-white">
                {isFa ? `تنظیمات کامل و اکولایزر: ${editingBot.name}` : `Bot Settings & Equalizer: ${editingBot.name}`}
              </h3>
              <button onClick={() => setEditingBot(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Section Tabs */}
            <div className="flex gap-2 border-b border-slate-800/80 pb-3">
              <button
                type="button"
                onClick={() => setSettingsTab('general')}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 ${
                  settingsTab === 'general' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Settings2 className="w-3.5 h-3.5" />
                {isFa ? 'اتصال و هویت' : 'Connection & Identity'}
              </button>
              <button
                type="button"
                onClick={() => setSettingsTab('audio')}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 ${
                  settingsTab === 'audio' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30' : 'text-slate-400 hover:text-white'
                }`}
              >
                <AudioWaveform className="w-3.5 h-3.5" />
                {isFa ? 'صدا و اکولایزر' : 'Audio & Equalizer'}
              </button>
              <button
                type="button"
                onClick={() => setSettingsTab('userpanel')}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 ${
                  settingsTab === 'userpanel' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                {isFa ? 'پنل کاربری' : 'User Panel'}
              </button>
            </div>

            {settingsTab === 'general' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2 p-3 rounded-xl bg-slate-950/40 border border-white/10 space-y-2">
                    <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editCfg.customConnectionEnabled)}
                        onChange={(e) =>
                          setEditCfg({ ...editCfg, customConnectionEnabled: e.target.checked })
                        }
                        className="w-4 h-4 accent-cyan-400"
                      />
                      <span className="font-medium">
                        {isFa
                          ? 'اتصال اختصاصی این بات (نادیده گرفتن تنظیمات سرور اصلی)'
                          : 'Use custom server for this bot (ignore main server profile)'}
                      </span>
                    </label>
                    <input
                      type="text"
                      value={editCfg.serverAddress || ''}
                      disabled={!editCfg.customConnectionEnabled}
                      onChange={(e) => setEditCfg({ ...editCfg, serverAddress: e.target.value })}
                      placeholder="92.114.50.45:9988"
                      className="glass-input w-full font-mono disabled:opacity-50"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">{isFa ? 'رمز عبور سرور (اختیاری)' : 'Server Password (Optional)'}</label>
                    <input
                      type="text"
                      value={editCfg.serverPassword || ''}
                      onChange={(e) => setEditCfg({ ...editCfg, serverPassword: e.target.value })}
                      className="glass-input w-full"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">{isFa ? 'چنل اختصاصی بات' : 'Target Channel'}</label>
                    <select
                      value={editCfg.channelId || ''}
                      onChange={(e) => setEditCfg({ ...editCfg, channelId: e.target.value })}
                      className="glass-input w-full"
                    >
                      {channels.map((c) => (
                        <option key={c.cid} value={c.cid}>#{c.cid} — {c.channel_name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">{isFa ? 'رمز عبور چنل (اختیاری)' : 'Channel Password (Optional)'}</label>
                    <input
                      type="text"
                      value={editCfg.channelPassword || ''}
                      onChange={(e) => setEditCfg({ ...editCfg, channelPassword: e.target.value })}
                      className="glass-input w-full"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">{isFa ? 'نام پایه بات' : 'Bot Nickname'}</label>
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => {
                        setEditName(e.target.value);
                        setEditCfg({ ...editCfg, nickname: e.target.value });
                      }}
                      className="glass-input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">{isFa ? 'نام در حالت بیکاری' : 'Idle Nickname'}</label>
                    <input
                      type="text"
                      value={editCfg.idleNickname || editName}
                      onChange={(e) => setEditCfg({ ...editCfg, idleNickname: e.target.value })}
                      className="glass-input w-full"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-slate-400 mb-1">{isFa ? 'توضیحات / مشخصات بات' : 'Bot Description'}</label>
                    <input
                      type="text"
                      value={editCfg.description || ''}
                      onChange={(e) => setEditCfg({ ...editCfg, description: e.target.value })}
                      placeholder={isFa ? 'مثلاً: بات موزیک گیم‌پلی' : 'e.g. Lounge Music Bot'}
                      className="glass-input w-full"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-slate-400 mb-1">
                      {isFa ? 'آیدی رول (Server Group) موزیک‌بات' : 'MusicBot Server Group ID'}
                    </label>
                    <input
                      type="text"
                      value={editCfg.musicBotGroupId || ''}
                      onChange={(e) => setEditCfg({ ...editCfg, musicBotGroupId: e.target.value.trim() })}
                      placeholder="e.g. 12"
                      className="glass-input w-full font-mono"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">{isFa ? 'سطح امنیتی آیدنتیتی (۸ تا ۲۰)' : 'Identity Security Level (8-20)'}</label>
                    <input
                      type="number"
                      min={8}
                      max={20}
                      value={editCfg.securityLevel ?? 8}
                      onChange={(e) => setEditCfg({ ...editCfg, securityLevel: Number(e.target.value) })}
                      className="glass-input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">{isFa ? 'تاخیر اتصال مجدد (ثانیه)' : 'Auto-Reconnect Delay (sec)'}</label>
                    <input
                      type="number"
                      min={5}
                      value={editCfg.reconnectDelaySec ?? 10}
                      onChange={(e) => setEditCfg({ ...editCfg, reconnectDelaySec: Number(e.target.value) })}
                      className="glass-input w-full"
                    />
                  </div>
                </div>

                <div className="space-y-2 p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                  <label className="block text-amber-300 font-medium">
                    {isFa ? 'قالب نام زنده هنگام پخش ({name}, {track}, {status})' : 'Now-Playing Nickname Template ({name}, {track}, {status})'}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {NAME_PRESETS.map((p) => (
                      <button
                        key={p.value}
                        type="button"
                        onClick={() => setEditCfg({ ...editCfg, playingNameTemplate: p.value })}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={editCfg.playingNameTemplate || '🎵 {name} | {track}'}
                    onChange={(e) => setEditCfg({ ...editCfg, playingNameTemplate: e.target.value })}
                    className="glass-input w-full"
                  />
                </div>

                <div className="flex flex-wrap gap-4 text-slate-300">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editCfg.autoReconnect ?? true}
                      onChange={(e) => setEditCfg({ ...editCfg, autoReconnect: e.target.checked })}
                    />
                    {isFa ? 'اتصال مجدد خودکار' : 'Auto-Reconnect'}
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editCfg.resolveWithYtDlp ?? true}
                      onChange={(e) => setEditCfg({ ...editCfg, resolveWithYtDlp: e.target.checked })}
                    />
                    {isFa ? 'پخش یوتیوب/ساندکلاد با yt-dlp' : 'Resolve YouTube/SoundCloud via yt-dlp'}
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(editCfg.chatCommandsEnabled)}
                      onChange={(e) => setEditCfg({ ...editCfg, chatCommandsEnabled: e.target.checked })}
                    />
                    {isFa ? 'دستورات چت (!play, !skip, !vol)' : 'Chat Commands (!play, !skip, !vol)'}
                  </label>
                </div>
              </div>
            )}

            {settingsTab === 'audio' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-slate-400 mb-1">{isFa ? 'کیفیت Opus' : 'Audio Bitrate Quality'}</label>
                    <select
                      value={editCfg.audioQuality || 'high'}
                      onChange={(e) => setEditCfg({ ...editCfg, audioQuality: e.target.value })}
                      className="glass-input w-full"
                    >
                      <option value="low">Low (64 kbps)</option>
                      <option value="medium">Medium (96 kbps)</option>
                      <option value="high">High (128 kbps)</option>
                      <option value="studio">Studio Opus (192 kbps)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">{isFa ? 'سقف ولوم (%)' : 'Max Volume (%)'}</label>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      value={editCfg.maxVolume ?? 100}
                      onChange={(e) => setEditCfg({ ...editCfg, maxVolume: Number(e.target.value) })}
                      className="glass-input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">{isFa ? 'پریست اکولایزر' : 'Equalizer Preset'}</label>
                    <select
                      value={editCfg.eqPreset || 'flat'}
                      onChange={(e) => applyEqPreset(e.target.value)}
                      className="glass-input w-full"
                    >
                      <option value="flat">{isFa ? 'عادی (Flat)' : 'Flat (Default)'}</option>
                      <option value="bass_boost">{isFa ? 'تقویت بیس (Bass Boost)' : 'Bass Boost'}</option>
                      <option value="vocal">{isFa ? 'تمرکز روی صدا (Vocal)' : 'Vocal Clarity'}</option>
                      <option value="pop">{isFa ? 'پاپ (Pop)' : 'Pop'}</option>
                      <option value="rock">{isFa ? 'راک (Rock)' : 'Rock'}</option>
                      <option value="electronic">{isFa ? 'الکترونیک (Electronic)' : 'Electronic / EDM'}</option>
                      <option value="treble_boost">{isFa ? 'شفافیت بالا (Treble)' : 'Treble Boost'}</option>
                      <option value="soft">{isFa ? 'ملایم (Soft)' : 'Soft / Warm'}</option>
                      <option value="custom">{isFa ? 'دستی (Custom)' : 'Custom'}</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/70 border border-slate-800 cursor-pointer">
                  <span>{isFa ? 'متعادل‌سازی خودکار بلندی صدا (Loudnorm / Dynamic Normalizer)' : 'Dynamic Loudness Normalization (Prevents quiet/loud jumps)'}</span>
                  <input
                    type="checkbox"
                    checked={editCfg.loudnorm ?? true}
                    onChange={(e) => setEditCfg({ ...editCfg, loudnorm: e.target.checked })}
                    className="w-4 h-4 accent-cyan-400"
                  />
                </label>

                <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-cyan-300">
                      {isFa ? 'اکولایزر ۵ بانده (-12dB تا +12dB)' : '5-Band Equalizer (-12dB to +12dB)'}
                    </span>
                    <button
                      type="button"
                      onClick={() => applyEqPreset('flat')}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300"
                    >
                      {isFa ? 'ریست' : 'Reset'}
                    </button>
                  </div>
                  <div className="grid grid-cols-5 gap-3 text-center">
                    {[
                      { key: 'eqBass', label: '60Hz', sub: isFa ? 'بیس' : 'Bass' },
                      { key: 'eqLowMid', label: '230Hz', sub: isFa ? 'لو-مید' : 'Low-Mid' },
                      { key: 'eqMid', label: '910Hz', sub: isFa ? 'مید' : 'Mid' },
                      { key: 'eqHighMid', label: '3.6kHz', sub: isFa ? 'های-مید' : 'High-Mid' },
                      { key: 'eqTreble', label: '14kHz', sub: isFa ? 'تریبل' : 'Treble' },
                    ].map((band) => {
                      const val = Number(editCfg[band.key] ?? 0);
                      return (
                        <div key={band.key} className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800/80 space-y-2">
                          <div className="text-[11px] font-semibold text-white">{band.label}</div>
                          <div className="text-[10px] text-slate-400">{band.sub}</div>
                          <input
                            type="range"
                            min={-12}
                            max={12}
                            step={1}
                            value={val}
                            onChange={(e) =>
                              setEditCfg({
                                ...editCfg,
                                eqPreset: 'custom',
                                [band.key]: Number(e.target.value),
                              })
                            }
                            className="w-full accent-cyan-400"
                          />
                          <div className="text-[11px] font-mono text-cyan-300">
                            {val > 0 ? `+${val}dB` : `${val}dB`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {settingsTab === 'userpanel' && (
              <div className="p-4 rounded-xl bg-indigo-950/25 border border-indigo-500/25 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-indigo-300 flex items-center gap-1.5">
                    <Link2 className="w-4 h-4" />
                    {isFa ? 'پنل کاربری اختصاصی (لینک پخش برای اعضا)' : 'Dedicated User Player Panel (Shareable Link)'}
                  </span>
                  <label className="flex items-center gap-2 text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(editCfg.userPanelEnabled)}
                      onChange={(e) =>
                        setEditCfg({
                          ...editCfg,
                          userPanelEnabled: e.target.checked,
                          userPanelSlug: editCfg.userPanelSlug || editingBot.id,
                        })
                      }
                    />
                    {isFa ? 'فعال' : 'Enabled'}
                  </label>
                </div>
                {editCfg.userPanelEnabled && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-400 mb-1">{isFa ? 'آدرس کوتاه (Slug)' : 'URL Slug'}</label>
                      <input
                        type="text"
                        value={editCfg.userPanelSlug || editingBot.id}
                        onChange={(e) => setEditCfg({ ...editCfg, userPanelSlug: e.target.value })}
                        placeholder="music1"
                        className="glass-input w-full font-mono text-xs"
                        dir="ltr"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">{isFa ? 'رمز عبور پنل کاربری' : 'Panel Password'}</label>
                      <input
                        type="text"
                        value={editCfg.userPanelPassword || ''}
                        onChange={(e) => setEditCfg({ ...editCfg, userPanelPassword: e.target.value })}
                        placeholder="123456"
                        className="glass-input w-full font-mono text-xs"
                        dir="ltr"
                      />
                    </div>
                    <div className="md:col-span-2 flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-950/70 border border-slate-800 text-[11px] text-slate-300">
                      <span className="truncate font-mono" dir="ltr">
                        {window.location.origin}/player/{editCfg.userPanelSlug || editingBot.id}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const url = `${window.location.origin}/player/${encodeURIComponent(
                            (editCfg.userPanelSlug || editingBot.id).trim()
                          )}`;
                          navigator.clipboard?.writeText(url);
                        }}
                        className="px-2.5 py-1 rounded bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/35 flex items-center gap-1 shrink-0"
                      >
                        <Copy className="w-3 h-3" />
                        {isFa ? 'کپی لینک' : 'Copy Link'}
                      </button>
                    </div>
                    <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-white/10">
                      <div>
                        <label className="block text-slate-400 mb-1">
                          {isFa ? 'ادمین‌های اختصاصی بات (UID یا DB ID، با کاما یا خط جدید)' : 'Dedicated Bot Admins (UID / DB ID)'}
                        </label>
                        <textarea
                          rows={2}
                          value={(editCfg.adminUids || []).join('\n')}
                          onChange={(e) =>
                            setEditCfg({
                              ...editCfg,
                              adminUids: e.target.value.split(/[\n,]/).map((s) => s.trim()).filter(Boolean),
                            })
                          }
                          placeholder="AbCdEfGh123456=..."
                          className="glass-input w-full font-mono text-xs"
                          dir="ltr"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">
                          {isFa ? 'سرور گروپ‌های مجاز این بات (مثال: 6,7)' : 'Allowed Server Group IDs (e.g. 6,7)'}
                        </label>
                        <input
                          type="text"
                          value={(editCfg.allowedGroupIds || []).join(',')}
                          onChange={(e) =>
                            setEditCfg({
                              ...editCfg,
                              allowedGroupIds: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                            })
                          }
                          placeholder="6,7"
                          className="glass-input w-full font-mono text-xs"
                          dir="ltr"
                        />
                        <p className="text-[10px] text-slate-500 mt-1">
                          {isFa
                            ? 'اگر خالی بماند، کاربران داخل چنل می‌توانند دستور بدهند.'
                            : 'Leave empty to allow channel members to run commands.'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
              <button onClick={() => setEditingBot(null)} className="btn-secondary text-sm">
                {isFa ? 'انصراف' : 'Cancel'}
              </button>
              <button onClick={saveSettings} className="btn-primary text-sm flex items-center gap-2">
                <Save className="w-4 h-4" />
                {isFa ? 'ذخیره و اعمال فوری' : 'Save & Apply Live'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
