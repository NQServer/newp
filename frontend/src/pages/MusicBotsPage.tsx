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
  X,
  Save,
} from 'lucide-react';
import { api } from '../lib/api';

interface MusicBotsPageProps {
  bots: any[];
  channels: any[];
  onRefresh: () => void;
  onToggleBot: (bot: any) => void;
}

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
  const [newChannelId, setNewChannelId] = useState(channels[0]?.cid || '1');

  const [editingBot, setEditingBot] = useState<any | null>(null);
  const [editName, setEditName] = useState('');
  const [editCfg, setEditCfg] = useState<any>({});
  const [spawningId, setSpawningId] = useState<string | null>(null);

  const loadData = async () => {
    const [st, pl, rd] = await Promise.all([
      api('/music/states').catch(() => ({ states: [] })),
      api('/music/playlists').catch(() => ({ playlists: [] })),
      api('/music/radios').catch(() => ({ radios: [] })),
    ]);
    setStates(st.states || []);
    setPlaylists(pl.playlists || []);
    setRadios(rd.radios || []);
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
          channelId: newChannelId || channels[0]?.cid || '1',
          nickname: newName || 'Jacob Music',
          description: 'TeaManager High-Quality MusicBot',
          volume: 50,
          maxVolume: 100,
          audioQuality: 'high',
          mode: 'voice',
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

  const spawnClient = async (botId: string) => {
    setSpawningId(botId);
    try {
      await api(`/music/${botId}/spawn`, { method: 'POST' });
      onRefresh();
      loadData();
    } finally {
      setSpawningId(null);
    }
  };

  const sendControl = async (botId: string, action: string, payload?: any) => {
    await api(`/music/${botId}/control`, {
      method: 'POST',
      body: JSON.stringify({ action, payload }),
    });
    loadData();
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
            هر موزیک‌بات به‌صورت جداگانه به سرور متصل شده و تنظیمات کیفیت، Auto-DJ و دستورات چت مختص به خود را دارد.
          </p>
        </div>
        <button onClick={() => setShowCreate(!showCreate)} className="btn-primary text-sm flex items-center gap-2">
          <Plus className="w-4 h-4" />
          ساخت موزیک‌بات جدید
        </button>
      </div>

      {showCreate && (
        <form onSubmit={createMusicBot} className="glass-card rounded-2xl p-5 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-xs text-slate-400 mb-1">نام بات در سرور (Nickname)</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="مثال: Jacob Radio 1"
              className="glass-input w-full"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">چنل پیش‌فرض بات</label>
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
                  <div className="w-11 h-11 rounded-xl bg-violet-500/20 text-violet-300 flex items-center justify-center">
                    <Disc3 className={`w-6 h-6 ${st.isPlaying ? 'animate-spin' : ''}`} />
                  </div>
                  <div>
                    <h4 className="font-semibold text-white">{bot.name}</h4>
                    <p className="text-xs text-slate-400">
                      {isConnectedClient
                        ? `کلاینت متصل (#${bot.config.teaspeakClientId || bot.config.teaspeakBotId}) • کیفیت: ${bot.config?.audioQuality || 'high'}`
                        : 'هنوز به عنوان کلاینت به سرور متصل نشده'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => spawnClient(bot.id)}
                    disabled={spawningId === bot.id}
                    className="px-2.5 py-1.5 rounded-xl text-xs font-medium bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25 border border-cyan-500/30 flex items-center gap-1"
                    title="اتصال شخصی بات به سرور TeaSpeak"
                  >
                    <Plug className="w-3.5 h-3.5" />
                    {spawningId === bot.id ? 'در حال اتصال...' : isConnectedClient ? 'اتصال مجدد' : 'اتصال به سرور'}
                  </button>
                  <button
                    onClick={() => onToggleBot(bot)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-medium ${
                      bot.enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {bot.enabled ? 'Auto-DJ روشن' : 'Auto-DJ خاموش'}
                  </button>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/80 text-xs flex items-center justify-between">
                <span className="text-slate-300 truncate">
                  {st.currentTrack ? `🎵 ${st.currentTrack.title}` : '⏹️ در حال انتظار برای پخش'}
                </span>
                <span className="text-slate-500 shrink-0">Prefix: {bot.config?.commandPrefix || '!'}</span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <button onClick={() => sendControl(bot.id, 'prev')} className="btn-secondary p-2 rounded-lg">
                    <SkipBack className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => sendControl(bot.id, st.isPlaying || st.isPaused ? 'pause' : 'autodj')}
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
              <h3 className="font-bold text-white">تنظیمات اختصاصی موزیک‌بات: {editingBot.name}</h3>
              <button onClick={() => setEditingBot(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">نام نمایشی در سرور (Nickname)</label>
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
                  <option value="low">Low (64 kbps — کم‌مصرف)</option>
                  <option value="medium">Medium (96 kbps — متعادل)</option>
                  <option value="high">High (192 kbps — باکیفیت)</option>
                  <option value="studio">Studio Opus (320 kbps — حداکثر کیفیت)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">سقف مجاز ولوم (Max Volume %)</label>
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
                <label className="block text-slate-400 mb-1">پیشوند دستورات چت (Command Prefix)</label>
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
                <label className="block text-slate-400 mb-1">رادیوی پیش‌فرض Auto-DJ (در صورت انتخاب رادیو)</label>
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
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-slate-300 pt-2">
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
                پاز خودکار پس از خالی شدن چنل
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(editCfg.autoResumeOnJoin)}
                  onChange={(e) => setEditCfg({ ...editCfg, autoResumeOnJoin: e.target.checked })}
                />
                ادامه پخش از همان نقطه با ورود کاربر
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
