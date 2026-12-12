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
} from 'lucide-react';
import { api } from '../lib/api';

interface MusicBotsPageProps {
  bots: any[];
  channels: any[];
  onRefresh: () => void;
  onToggleBot: (bot: any) => void;
}

const NAME_PRESETS = [
  { label: '🎵 {name} | {track}', value: '🎵 {name} | {track}' },
  { label: '🎧 {name} ❖ {track}', value: '🎧 {name} ❖ {track}' },
  { label: '▶ {track} — {name}', value: '▶ {track} — {name}' },
  { label: '[{status}] {name} • {track}', value: '[{status}] {name} • {track}' },
];

export const MusicBotsPage: React.FC<MusicBotsPageProps> = ({
  bots,
  channels,
  onRefresh,
  onToggleBot,
}) => {
  const musicBots = bots.filter((b) => b.type === 'music');
  const [states, setStates] = useState<any[]>([]);
  const [playlists, setPlaylists] = useState<any[]>([]);
  const [radios, setRadios] = useState<any[]>([]);

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newServerAddress, setNewServerAddress] = useState('');
  const [newChannelId, setNewChannelId] = useState(channels[0]?.cid || '1');

  const [editingBot, setEditingBot] = useState<any | null>(null);
  const [editName, setEditName] = useState('');
  const [editCfg, setEditCfg] = useState<any>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [quickUrls, setQuickUrls] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadData = async () => {
    const [st, pl, rd, sp] = await Promise.all([
      api('/music/states').catch(() => ({ states: [] })),
      api('/music/playlists').catch(() => ({ playlists: [] })),
      api('/music/radios').catch(() => ({ radios: [] })),
      api('/settings/server-profile').catch(() => ({ profile: null })),
    ]);
    setStates(st.states || []);
    setPlaylists(pl.playlists || []);
    setRadios(rd.radios || []);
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
          mode: 'voice',
          autoReconnect: true,
          reconnectDelaySec: 10,
          resolveWithYtDlp: true,
          autoDjEnabled: true,
          autoDjPlaylistId: 'pl_autodj_default',
          autoDjRadioUrl: '',
          autoPauseWhenEmpty: true,
          emptyPauseDelaySec: 15,
          autoResumeOnJoin: true,
          chatCommandsEnabled: true,
          commandPrefix: '!',
          shuffle: true,
          repeat: 'all',
          intervalSec: 10,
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
      setErrorMsg(`خطا در اتصال/قطع اتصال ${bot.name}: ${err.message}`);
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
      loadData();
    } catch (err: any) {
      setErrorMsg(`خطا در کنترل موزیک‌بات (${action}): ${err.message}`);
    }
  };

  const quickAssignPlaylist = async (bot: any, playlistId: string) => {
    await api(`/bots/${bot.id}`, {
      method: 'PUT',
      body: JSON.stringify({ config: { ...bot.config, autoDjPlaylistId: playlistId } }),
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
  };

  const deleteBot = async (id: string) => {
    await api(`/bots/${id}`, { method: 'DELETE' });
    onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold text-white">موزیک‌بات‌های اختصاصی (کلاینت مستقل TeaSpeak)</h3>
          <p className="text-xs text-slate-400">
            اتصال و قطع اتصال مستقل به چنل، انتخاب پلی‌لیست، اتو ریکانکت، تغییر نام زنده هنگام پخش و تنظیمات کامل.
          </p>
        </div>
        <button onClick={() => setShowCreate(!showCreate)} className="btn-primary text-sm flex items-center gap-2">
          <Plus className="w-4 h-4" />
          ساخت موزیک‌بات جدید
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
            <label className="block text-xs text-slate-400 mb-1">نام بات در سرور (Nickname)</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="مثال: Jacob Music"
              className="glass-input w-full"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">آدرس سرور و پورت ویس</label>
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
            <label className="block text-xs text-slate-400 mb-1">چنل اتصال بات</label>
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
            <button type="submit" className="btn-primary flex-1 text-sm">ساخت بات</button>
            <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary text-sm">انصراف</button>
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
          };
          const isConnectedClient = Boolean(bot.config?.teaspeakClientId || bot.config?.teaspeakBotId);

          return (
            <div key={bot.id} className="glass-card rounded-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                    isConnectedClient ? 'bg-emerald-500/20 text-emerald-300' : 'bg-violet-500/20 text-violet-300'
                  }`}>
                    <Disc3 className={`w-6 h-6 ${st.isPlaying ? 'animate-spin' : ''}`} />
                  </div>
                  <div>
                    <h4 className="font-semibold text-white">{bot.name}</h4>
                    <p className="text-xs text-slate-400">
                      {isConnectedClient
                        ? `متصل به ${bot.config?.serverAddress || 'سرور'} • چنل #${bot.config?.channelId} (کلاینت #${bot.config.teaspeakClientId || bot.config.teaspeakBotId})`
                        : `آماده اتصال به ${bot.config?.serverAddress || 'پروفایل سرور'} • چنل #${bot.config?.channelId || '?'}`}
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
                        {copiedId === bot.id ? 'لینک پنل کپی شد!' : `کپی لینک پنل کاربر (/player/${bot.config?.userPanelSlug || bot.id})`}
                      </button>
                    )}
                    {bot.last_error && (
                      <p className="text-[11px] text-rose-400 mt-0.5 truncate max-w-[260px]" title={bot.last_error}>
                        خطا: {bot.last_error}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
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
                    {busyId === bot.id ? 'صبر کنید...' : isConnectedClient ? 'قطع اتصال' : 'اتصال به چنل'}
                  </button>

                  <button
                    onClick={() => onToggleBot(bot)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-medium ${
                      bot.enabled ? 'bg-cyan-500/20 text-cyan-300' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {bot.enabled ? 'Auto-DJ روشن' : 'Auto-DJ خاموش'}
                  </button>
                </div>
              </div>

              {/* Quick Playlist Selector & Now Playing */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800/80 text-xs flex items-center">
                  <span className="text-slate-300 truncate">
                    {st.currentTrack ? `🎵 ${st.currentTrack.title}` : '⏹️ در حال انتظار برای پخش'}
                  </span>
                </div>
                <select
                  value={bot.config?.autoDjPlaylistId || ''}
                  onChange={(e) => quickAssignPlaylist(bot, e.target.value)}
                  className="glass-input py-2 text-xs"
                >
                  <option value="">انتخاب پلی‌لیست برای پخش...</option>
                  {playlists.map((p) => (
                    <option key={p.id} value={p.id}>پلی‌لیست: {p.name}</option>
                  ))}
                </select>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={quickUrls[bot.id] || ''}
                  onChange={(e) => setQuickUrls({ ...quickUrls, [bot.id]: e.target.value })}
                  placeholder="لینک مستقیم YouTube / Radio / MP3 برای پخش فوری..."
                  className="glass-input flex-1 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const u = (quickUrls[bot.id] || '').trim();
                    if (u) sendControl(bot.id, 'play', { url: u, title: u });
                  }}
                  className="btn-secondary py-1.5 px-3 text-xs shrink-0"
                >
                  پخش لینک
                </button>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <button onClick={() => sendControl(bot.id, 'prev')} className="btn-secondary p-2 rounded-lg">
                    <SkipBack className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => sendControl(bot.id, st.isPlaying ? 'pause' : st.isPaused ? 'resume' : 'play', { playlistId: bot.config?.autoDjPlaylistId })}
                    className="btn-primary p-2.5 rounded-lg"
                  >
                    {st.isPlaying && !st.isPaused ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </button>
                  <button onClick={() => sendControl(bot.id, 'stop')} className="btn-secondary p-2 rounded-lg">
                    <Square className="w-4 h-4" />
                  </button>
                  <button onClick={() => sendControl(bot.id, 'next')} className="btn-secondary p-2 rounded-lg">
                    <SkipForward className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2 flex-1 max-w-[180px]">
                  <Volume2 className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="range"
                    min={0}
                    max={bot.config?.maxVolume ?? 100}
                    value={st.volume}
                    onChange={(e) => sendControl(bot.id, 'volume', { volume: Number(e.target.value) })}
                    className="w-full accent-cyan-500"
                  />
                  <span className="text-xs text-slate-400 w-8">{st.volume}%</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
                <div className="flex gap-2">
                  <button
                    onClick={() => sendControl(bot.id, 'mode', { mode: st.mode === 'voice' ? 'whisper' : 'voice' })}
                    className="px-3 py-1.5 rounded-xl text-xs bg-slate-800 text-slate-200 hover:bg-slate-700"
                  >
                    حالت: {st.mode === 'whisper' ? 'Whisper' : 'Voice'}
                  </button>
                  <button
                    onClick={() => {
                      setEditingBot(bot);
                      setEditName(bot.name);
                      setEditCfg({ ...bot.config });
                    }}
                    className="px-3 py-1.5 rounded-xl text-xs bg-slate-800 text-cyan-300 hover:bg-slate-700 flex items-center gap-1.5"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    تنظیمات کامل بات
                  </button>
                </div>

                <button onClick={() => deleteBot(bot.id)} className="p-2 text-slate-400 hover:text-rose-400">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Individual Per-Bot Full Settings Modal */}
      {editingBot && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card rounded-3xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-white">تنظیمات کامل موزیک‌بات: {editingBot.name}</h3>
              <button onClick={() => setEditingBot(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="md:col-span-2">
                <label className="block text-slate-400 mb-1">آدرس سرور و پورت ویس (مثال: 92.114.50.45:9988)</label>
                <input
                  type="text"
                  value={editCfg.serverAddress || ''}
                  onChange={(e) => setEditCfg({ ...editCfg, serverAddress: e.target.value })}
                  placeholder="92.114.50.45:9988"
                  className="glass-input w-full font-mono"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">رمز سرور (اختیاری)</label>
                <input
                  type="password"
                  value={editCfg.serverPassword || ''}
                  onChange={(e) => setEditCfg({ ...editCfg, serverPassword: e.target.value })}
                  placeholder="در صورت داشتن پسورد سرور"
                  className="glass-input w-full"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">رمز چنل (اختیاری)</label>
                <input
                  type="password"
                  value={editCfg.channelPassword || ''}
                  onChange={(e) => setEditCfg({ ...editCfg, channelPassword: e.target.value })}
                  placeholder="در صورت داشتن پسورد چنل"
                  className="glass-input w-full"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">سطح امنیت هویت (Security Level)</label>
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
                <label className="block text-slate-400 mb-1">نام پایه بات (Nickname)</label>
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
                <label className="block text-slate-400 mb-1">نام در حالت بیکاری (Idle Nickname)</label>
                <input
                  type="text"
                  value={editCfg.idleNickname || editName}
                  onChange={(e) => setEditCfg({ ...editCfg, idleNickname: e.target.value })}
                  className="glass-input w-full"
                />
              </div>

              <div className="md:col-span-2 space-y-2 p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                <label className="block text-amber-300 font-medium">
                  قالب تغییر نام بات هنگام پخش موزیک ({'{name}'}, {'{track}'}, {'{status}'})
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

              <div>
                <label className="block text-slate-400 mb-1">چنل اختصاصی بات</label>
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
                <label className="block text-slate-400 mb-1">کیفیت پخش صدا (Audio Quality)</label>
                <select
                  value={editCfg.audioQuality || 'high'}
                  onChange={(e) => setEditCfg({ ...editCfg, audioQuality: e.target.value })}
                  className="glass-input w-full"
                >
                  <option value="low">Low (64 kbps)</option>
                  <option value="medium">Medium (96 kbps)</option>
                  <option value="high">High (192 kbps)</option>
                  <option value="studio">Studio Opus (320 kbps)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">سقف مجاز ولوم (%)</label>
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
                <label className="block text-slate-400 mb-1">پیشوند دستورات چت</label>
                <input
                  type="text"
                  value={editCfg.commandPrefix || '!'}
                  onChange={(e) => setEditCfg({ ...editCfg, commandPrefix: e.target.value })}
                  className="glass-input w-full"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">پلی‌لیست Auto-DJ</label>
                <select
                  value={editCfg.autoDjPlaylistId || ''}
                  onChange={(e) => setEditCfg({ ...editCfg, autoDjPlaylistId: e.target.value })}
                  className="glass-input w-full"
                >
                  <option value="">پخش از رادیو (بدون پلی‌لیست)</option>
                  {playlists.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">رادیوی پیش‌فرض Auto-DJ</label>
                <select
                  value={editCfg.autoDjRadioUrl || ''}
                  onChange={(e) => setEditCfg({ ...editCfg, autoDjRadioUrl: e.target.value })}
                  className="glass-input w-full"
                >
                  <option value="">انتخاب ایستگاه رادیو...</option>
                  {radios.map((r) => (
                    <option key={r.id} value={r.url}>{r.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">تاخیر پاز در چنل خالی (ثانیه)</label>
                <input
                  type="number"
                  min={0}
                  value={editCfg.emptyPauseDelaySec ?? 15}
                  onChange={(e) => setEditCfg({ ...editCfg, emptyPauseDelaySec: Number(e.target.value) })}
                  className="glass-input w-full"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">تاخیر Auto-Reconnect (ثانیه)</label>
                <input
                  type="number"
                  min={5}
                  value={editCfg.reconnectDelaySec ?? 10}
                  onChange={(e) => setEditCfg({ ...editCfg, reconnectDelaySec: Number(e.target.value) })}
                  className="glass-input w-full"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-slate-300 pt-2">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editCfg.autoReconnect ?? true}
                  onChange={(e) => setEditCfg({ ...editCfg, autoReconnect: e.target.checked })}
                />
                اتو ریکانکت خودکار در صورت قطع شدن
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editCfg.resolveWithYtDlp ?? true}
                  onChange={(e) => setEditCfg({ ...editCfg, resolveWithYtDlp: e.target.checked })}
                />
                استخراج مستقیم لینک صوتی با yt-dlp / ffmpeg
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(editCfg.autoDjEnabled)}
                  onChange={(e) => setEditCfg({ ...editCfg, autoDjEnabled: e.target.checked })}
                />
                Auto-DJ خودکار
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(editCfg.autoPauseWhenEmpty)}
                  onChange={(e) => setEditCfg({ ...editCfg, autoPauseWhenEmpty: e.target.checked })}
                />
                پاز خودکار در چنل خالی
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(editCfg.autoResumeOnJoin)}
                  onChange={(e) => setEditCfg({ ...editCfg, autoResumeOnJoin: e.target.checked })}
                />
                ادامه از همان نقطه با ورود کاربر
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(editCfg.chatCommandsEnabled)}
                  onChange={(e) => setEditCfg({ ...editCfg, chatCommandsEnabled: e.target.checked })}
                />
                دستورات چت (!play, !radio, !skip, !vol)
              </label>
            </div>

            <div className="p-4 rounded-xl bg-indigo-950/25 border border-indigo-500/25 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-indigo-300 flex items-center gap-1.5">
                  <Link2 className="w-4 h-4" />
                  پنل کاربری اختصاصی (لینک پخش موزیک برای بچه‌ها)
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
                  فعال‌سازی پنل کاربری
                </label>
              </div>
              {editCfg.userPanelEnabled && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">آدرس اختصاصی (Slug)</label>
                    <input
                      type="text"
                      value={editCfg.userPanelSlug || editingBot.id}
                      onChange={(e) => setEditCfg({ ...editCfg, userPanelSlug: e.target.value })}
                      placeholder="مثال: music1"
                      className="glass-input w-full font-mono text-xs"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">رمز عبور پنل کاربری</label>
                    <input
                      type="text"
                      value={editCfg.userPanelPassword || ''}
                      onChange={(e) => setEditCfg({ ...editCfg, userPanelPassword: e.target.value })}
                      placeholder="مثال: 123456"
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
                      کپی لینک
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
              <button onClick={() => setEditingBot(null)} className="btn-secondary text-sm">انصراف</button>
              <button onClick={saveSettings} className="btn-primary text-sm flex items-center gap-2">
                <Save className="w-4 h-4" />
                ذخیره تنظیمات
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
