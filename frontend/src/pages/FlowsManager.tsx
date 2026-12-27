import React, { useEffect, useState } from 'react';
import {
  Clock,
  Users,
  ShieldAlert,
  Sparkles,
  UserCheck,
  Plus,
  Play,
  Square,
  Trash2,
  Sliders,
  X,
  Save,
  Moon,
  FolderPlus,
  Plug,
  Unplug,
} from 'lucide-react';
import { api } from '../lib/api';
import { Lang } from '../i18n/translations';

interface FlowsManagerProps {
  lang?: Lang;
  bots: any[];
  channels: any[];
  onRefresh: () => void;
  onToggleBot: (bot: any) => void;
}

export const FlowsManager: React.FC<FlowsManagerProps> = ({
  lang = 'en',
  bots,
  channels,
  onRefresh,
  onToggleBot,
}) => {
  const isFa = lang === 'fa';
  const flowBots = bots.filter((b) => b.type !== 'music');
  const musicBots = bots.filter((b) => b.type === 'music');

  const [playlists, setPlaylists] = useState<any[]>([]);
  const [radios, setRadios] = useState<any[]>([]);
  const [audioFiles, setAudioFiles] = useState<any[]>([]);
  const [editingBot, setEditingBot] = useState<any | null>(null);
  const [editName, setEditName] = useState('');
  const [editCfg, setEditCfg] = useState<any>({});
  const [clockPreview, setClockPreview] = useState('');
  const [busyWelcomeId, setBusyWelcomeId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    Promise.all([api('/music/playlists'), api('/music/radios'), api('/music/audio')])
      .then(([pl, rd, au]) => {
        setPlaylists(pl.playlists || []);
        setRadios(rd.radios || []);
        setAudioFiles(au.files || []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (editingBot?.type === 'clock') {
      api('/bots/clock-preview', { method: 'POST', body: JSON.stringify(editCfg) })
        .then((r) => setClockPreview(r.preview))
        .catch(() => {});
    }
  }, [editCfg, editingBot]);

  const createPresetFlow = async (preset: 'clock' | 'online_count' | 'staff_count' | 'support_poke' | 'welcome' | 'afk' | 'temp_channel' | 'temp_music_bot') => {
    const firstCid = channels[0]?.cid || '1';
    const presets: Record<string, { name: string; type: string; config: any }> = {
      clock: {
        name: isFa ? 'بات ساعت و تاریخ' : 'Clock & Date Bot',
        type: 'clock',
        config: {
          channelId: firstCid,
          template: '🕒 {time} | 📅 {date}',
          timezone: 'Asia/Tehran',
          calendar: 'jalali',
          use24Hour: true,
          persianDigits: false,
          intervalSec: 15,
          updateDescription: false,
          descriptionTemplate: 'Date: {weekday} {date}',
        },
      },
      online_count: {
        name: isFa ? 'شمارنده کاربران آنلاین' : 'Online Users Counter',
        type: 'count',
        config: {
          mode: 'online',
          channelId: firstCid,
          template: '[cspacer]❖[ Oɴʟɪɴᴇ: {online}/{max} ]❖',
          excludeQueries: true,
          excludeMusicBots: true,
          staffGroupIds: [],
          intervalSec: 15,
          updateDescription: false,
          descriptionTemplate: 'Online: {online} / {max} ({percent}%)',
        },
      },
      staff_count: {
        name: isFa ? 'شمارنده استاف آنلاین' : 'Online Staff Counter',
        type: 'count',
        config: {
          mode: 'staff',
          channelId: firstCid,
          template: '[cspacer]❖[ Sᴜᴘᴘᴏʀᴛ Oɴʟɪɴᴇ: {staff} ]❖',
          excludeQueries: true,
          excludeMusicBots: true,
          excludeAfkStaff: true,
          afkMaxIdleMinutes: 15,
          staffGroupIds: ['6'],
          intervalSec: 15,
          updateDescription: false,
          descriptionTemplate: 'Support Staff Online: {staff}',
        },
      },
      support_poke: {
        name: isFa ? 'بات پوک استاف چنل ساپورت' : 'Support Staff Poke Bot',
        type: 'automation',
        config: {
          flowType: 'support_poke',
          supportPokeEnabled: true,
          supportChannelIds: [firstCid],
          staffGroupIds: ['6'],
          pokeMessage: '🔔 کاربر {nickname} در چنل {channel} منتظر پشتیبانی است!',
          pokeNotifyMode: 'poke',
          pokeCooldownSec: 30,
          skipIfStaffInChannel: true,
          welcomeEnabled: false,
          afkMoverEnabled: false,
          intervalSec: 30,
        },
      },
      welcome: {
        name: isFa ? 'بات ولکام و موزیک خوشامدگویی' : 'Welcome Bot & Audio',
        type: 'automation',
        config: {
          flowType: 'welcome',
          welcomeEnabled: true,
          welcomeMode: 'poke',
          welcomeMessage: 'خوش آمدید {nickname} به سرور ما!',
          welcomeBotNickname: 'Jacob Welcome',
          welcomeChannelId: firstCid,
          welcomeMusicEnabled: false,
          welcomeMusicBotId: musicBots[0]?.id || '',
          welcomeAudioSource: 'playlist',
          welcomePlaylistId: 'pl_autodj_default',
          welcomeRadioUrl: '',
          welcomeAudioUrl: '',
          welcomeEmptyPauseSec: 10,
          welcomeAutoResume: true,
          supportPokeEnabled: false,
          afkMoverEnabled: false,
          intervalSec: 15,
        },
      },
      afk: {
        name: isFa ? 'انتقال خودکار کاربران AFK' : 'AFK Auto-Mover',
        type: 'automation',
        config: {
          flowType: 'afk_mover',
          afkMoverEnabled: true,
          afkChannelId: firstCid,
          afkMaxIdleMinutes: 15,
          ignoreGroupIds: [],
          welcomeEnabled: false,
          supportPokeEnabled: false,
          intervalSec: 30,
        },
      },
      temp_channel: {
        name: isFa ? 'بات ساخت چنل موقت' : 'Temporary Channel Creator',
        type: 'automation',
        config: {
          flowType: 'temp_channel',
          tempChannelEnabled: true,
          tempTriggerChannelId: firstCid,
          tempNameTemplate: '🔒 {username}',
          tempPasswordLength: 6,
          tempPasswordMode: 'numeric',
          tempAdminGroupId: '5',
          tempMaxClients: -1,
          tempEmptyDeleteMinutes: 10,
          tempPmTemplate:
            '✅ چنل موقت شما ساخته شد!\n📌 نام چنل: {channel}\n🔑 رمز عبور: {password}\n👑 دسترسی Channel Admin به شما داده شد.\n⚠️ در صورت خالی ماندن چنل به مدت {minutes} دقیقه، چنل بصورت خودکار حذف می‌شود.',
          welcomeEnabled: false,
          supportPokeEnabled: false,
          afkMoverEnabled: false,
          intervalSec: 15,
        },
      },
      temp_music_bot: {
        name: isFa ? 'بات ساخت موزیک‌بات شخصی موقت' : 'Temp Personal Music Bot Flow',
        type: 'automation',
        config: {
          flowType: 'temp_music_bot',
          tempMusicBotEnabled: true,
          tempMusicTriggerChannelId: firstCid,
          tempMusicMaxMinutes: 60,
          panelBaseUrl: window.location.origin,
          welcomeEnabled: false,
          supportPokeEnabled: false,
          afkMoverEnabled: false,
          intervalSec: 20,
        },
      },
    };

    const p = presets[preset];
    await api('/bots', {
      method: 'POST',
      body: JSON.stringify({ ...p, enabled: false }),
    });
    onRefresh();
  };

  const openEditor = (bot: any) => {
    setEditingBot(bot);
    setEditName(bot.name);
    setEditCfg({ ...bot.config });
  };

  const saveEditor = async () => {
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

  const toggleWelcomePhysical = async (bot: any) => {
    const isConnected = Boolean(bot.config?.welcomeBotConnected || bot.config?.welcomeBotClientId);
    setBusyWelcomeId(bot.id);
    setErrorMsg('');
    try {
      await api(`/bots/${bot.id}/${isConnected ? 'welcome-disconnect' : 'welcome-connect'}`, {
        method: 'POST',
      });
      onRefresh();
    } catch (err: any) {
      setErrorMsg(`خطا در اتصال بات فیزیکی ولکام: ${err.message}`);
      onRefresh();
    } finally {
      setBusyWelcomeId(null);
    }
  };

  const getMeta = (b: any) => {
    if (b.type === 'clock') return { label: isFa ? 'بات ساعت و تاریخ' : 'Clock & Date Bot', icon: Clock, color: 'text-amber-400 bg-amber-500/15' };
    if (b.type === 'count' && b.config?.mode === 'staff') {
      return { label: isFa ? 'شمارنده استاف آنلاین' : 'Staff Counter', icon: UserCheck, color: 'text-emerald-400 bg-emerald-500/15' };
    }
    if (b.type === 'count') return { label: isFa ? 'شمارنده آنلاین سرور' : 'Online Counter', icon: Users, color: 'text-cyan-400 bg-cyan-500/15' };
    if (b.config?.flowType === 'support_poke' || b.config?.supportPokeEnabled) {
      return { label: isFa ? 'پوک استاف ساپورت' : 'Support Poke', icon: ShieldAlert, color: 'text-rose-400 bg-rose-500/15' };
    }
    if (b.config?.flowType === 'temp_music_bot' || b.config?.tempMusicBotEnabled) {
      return { label: isFa ? 'موزیک‌بات شخصی موقت' : 'Temp Music Bot', icon: Sparkles, color: 'text-fuchsia-400 bg-fuchsia-500/15' };
    }
    if (b.config?.flowType === 'temp_channel' || b.config?.tempChannelEnabled) {
      return { label: isFa ? 'چنل موقت خودکار' : 'Temp Channel Bot', icon: FolderPlus, color: 'text-teal-400 bg-teal-500/15' };
    }
    if (b.config?.flowType === 'afk_mover' || b.config?.afkMoverEnabled) {
      return { label: isFa ? 'انتقال خودکار AFK' : 'AFK Mover', icon: Moon, color: 'text-indigo-400 bg-indigo-500/15' };
    }
    return { label: isFa ? 'ولکام و موزیک خوشامد' : 'Welcome Bot', icon: Sparkles, color: 'text-violet-400 bg-violet-500/15' };
  };

  return (
    <div className="space-y-6">
      {/* Quick Preset Flow Creators */}
      <div className="glass-card rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-white">{isFa ? 'ساخت سریع فلو و بات خدماتی جدید:' : 'Quick Create Service / Flow Bot:'}</h3>
        <div className="flex flex-wrap gap-2.5">
          <button onClick={() => createPresetFlow('clock')} className="btn-secondary text-xs flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 text-amber-400" /> {isFa ? 'بات ساعت روی کانال' : 'Channel Clock Bot'}
          </button>
          <button onClick={() => createPresetFlow('online_count')} className="btn-secondary text-xs flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 text-cyan-400" /> {isFa ? 'شمارنده آنلاین سرور' : 'Online Counter'}
          </button>
          <button onClick={() => createPresetFlow('staff_count')} className="btn-secondary text-xs flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 text-emerald-400" /> {isFa ? 'شمارنده استاف (Sᴜᴘᴘᴏʀᴛ Oɴʟɪɴᴇ)' : 'Staff Counter'}
          </button>
          <button onClick={() => createPresetFlow('support_poke')} className="btn-secondary text-xs flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 text-rose-400" /> {isFa ? 'بات پوک استاف ساپورت' : 'Support Poke Bot'}
          </button>
          <button onClick={() => createPresetFlow('welcome')} className="btn-secondary text-xs flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 text-violet-400" /> {isFa ? 'بات ولکام + موزیک' : 'Welcome Bot + Audio'}
          </button>
          <button onClick={() => createPresetFlow('afk')} className="btn-secondary text-xs flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 text-indigo-400" /> {isFa ? 'انتقال خودکار AFK' : 'AFK Mover'}
          </button>
          <button onClick={() => createPresetFlow('temp_channel')} className="btn-secondary text-xs flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 text-teal-400" /> {isFa ? 'بات ساخت چنل موقت' : 'Temp Channel Bot'}
          </button>
          <button onClick={() => createPresetFlow('temp_music_bot')} className="btn-secondary text-xs flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 text-fuchsia-400" /> {isFa ? 'بات موزیک شخصی موقت (۶۰ دقیقه)' : 'Temp Personal Music Bot'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg('')} className="text-rose-300 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Active Flows Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {flowBots.map((bot) => {
          const meta = getMeta(bot);
          const Icon = meta.icon;
          return (
            <div key={bot.id} className="glass-card rounded-2xl p-5 space-y-4">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${meta.color}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-white">{bot.name}</h4>
                    <p className="text-xs text-slate-400">{meta.label}</p>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${
                    bot.status === 'running'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : bot.status === 'error'
                      ? 'bg-rose-500/15 text-rose-300'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {bot.status === 'running' ? (isFa ? 'فعال' : 'Running') : bot.status === 'error' ? (isFa ? 'خطا' : 'Error') : isFa ? 'متوقف' : 'Stopped'}
                </span>
              </div>

              {bot.config?.template && (
                <p className="text-xs font-mono text-cyan-200 bg-slate-950/70 rounded-lg p-2 truncate" dir="auto">
                  {bot.config.template}
                </p>
              )}

              {bot.last_error && (
                <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg p-2">
                  {bot.last_error}
                </p>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onToggleBot(bot)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition ${
                      bot.enabled
                        ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                        : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    }`}
                  >
                    {bot.enabled ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {bot.enabled ? (isFa ? 'توقف' : 'Stop') : isFa ? 'شروع' : 'Start'}
                  </button>



                  <button
                    onClick={() => openEditor(bot)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
                  >
                    <Sliders className="w-3.5 h-3.5 text-cyan-400" />
                    {isFa ? 'تنظیمات کامل' : 'Settings'}
                  </button>
                </div>

                <button
                  onClick={() => deleteBot(bot.id)}
                  className="p-2 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Full Granular Settings Modal */}
      {editingBot && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card rounded-3xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-white text-lg">{isFa ? `تنظیمات کامل: ${editingBot.name}` : `Settings: ${editingBot.name}`}</h3>
              <button onClick={() => setEditingBot(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">نام نمایشی فلو در پنل</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="glass-input w-full"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">بازه بررسی / بروزرسانی (ثانیه)</label>
                <input
                  type="number"
                  min={5}
                  value={editCfg.intervalSec ?? 15}
                  onChange={(e) => setEditCfg({ ...editCfg, intervalSec: Number(e.target.value) })}
                  className="glass-input w-full"
                />
              </div>
            </div>

            {/* CLOCK SETTINGS */}
            {editingBot.type === 'clock' && (
              <div className="space-y-3 border-t border-slate-800 pt-4">
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex justify-between text-xs">
                  <span className="text-amber-200">پیش‌نمایش زنده:</span>
                  <span className="font-semibold text-white" dir="auto">{clockPreview}</span>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">چنل هدف</label>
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
                  <label className="block text-xs text-slate-400 mb-1">
                    قالب نام کانال ({'{time}'}, {'{time_sec}'}, {'{date}'}, {'{shamsi}'}, {'{gregorian}'}, {'{weekday}'}, {'{online}'})
                  </label>
                  <input
                    type="text"
                    value={editCfg.template || ''}
                    onChange={(e) => setEditCfg({ ...editCfg, template: e.target.value })}
                    className="glass-input w-full"
                    dir="ltr"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {[
                      '🕒 {time} | 📅 {date}',
                      '[cspacer]❖[ {time} • {date} ]❖',
                      '⏰ {time_sec} | {weekday}',
                      '『 {date} 』 ⌚ {time}',
                      '🌐 {gregorian} | 🇮🇷 {shamsi}',
                    ].map((tpl) => (
                      <button
                        key={tpl}
                        type="button"
                        onClick={() => setEditCfg({ ...editCfg, template: tpl })}
                        className="px-2 py-1 rounded-lg text-[10px] bg-white/5 hover:bg-cyan-500/20 border border-white/10 text-slate-300 transition font-mono"
                        dir="ltr"
                      >
                        {tpl}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={editCfg.timezone || 'Asia/Tehran'}
                    onChange={(e) => setEditCfg({ ...editCfg, timezone: e.target.value })}
                    className="glass-input"
                  >
                    <option value="Asia/Tehran">Asia/Tehran</option>
                    <option value="Europe/Berlin">Europe/Berlin</option>
                    <option value="UTC">UTC</option>
                  </select>
                  <select
                    value={editCfg.calendar || 'jalali'}
                    onChange={(e) => setEditCfg({ ...editCfg, calendar: e.target.value })}
                    className="glass-input"
                  >
                    <option value="jalali">شمسی</option>
                    <option value="gregorian">میلادی</option>
                  </select>
                </div>
                <div className="flex flex-wrap gap-4 text-xs text-slate-300">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={editCfg.use24Hour ?? true} onChange={(e) => setEditCfg({ ...editCfg, use24Hour: e.target.checked })} />
                    ۲۴ ساعته
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={editCfg.persianDigits ?? true} onChange={(e) => setEditCfg({ ...editCfg, persianDigits: e.target.checked })} />
                    اعداد فارسی
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={editCfg.updateDescription ?? false} onChange={(e) => setEditCfg({ ...editCfg, updateDescription: e.target.checked })} />
                    آپدیت توضیحات چنل (Description)
                  </label>
                </div>
                {editCfg.updateDescription && (
                  <input
                    type="text"
                    value={editCfg.descriptionTemplate || ''}
                    onChange={(e) => setEditCfg({ ...editCfg, descriptionTemplate: e.target.value })}
                    placeholder="قالب توضیحات چنل..."
                    className="glass-input w-full"
                  />
                )}
              </div>
            )}

            {/* COUNT / STAFF ONLINE SETTINGS */}
            {editingBot.type === 'count' && (
              <div className="space-y-3 border-t border-slate-800 pt-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">چنل هدف</label>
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
                  <label className="block text-xs text-slate-400 mb-1">
                    قالب نام چنل ({'{online}'}, {'{max}'}, {'{staff}'}, {'{percent}'}, {'{channels}'})
                  </label>
                  <input
                    type="text"
                    value={editCfg.template || ''}
                    onChange={(e) => setEditCfg({ ...editCfg, template: e.target.value })}
                    className="glass-input w-full font-mono text-xs"
                    dir="ltr"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {[
                      '[cspacer]❖[ Oɴʟɪɴᴇ: {online}/{max} ]❖',
                      '[cspacer]❖[ Sᴜᴘᴘᴏʀᴛ Oɴʟɪɴᴇ: {staff} ]❖',
                      '『 👥 {online}/{max} • {percent}% 』',
                      '🛡 Staff: {staff} | Users: {online}',
                      '╭─ Online: {online}/{max} ─╮',
                    ].map((tpl) => (
                      <button
                        key={tpl}
                        type="button"
                        onClick={() => setEditCfg({ ...editCfg, template: tpl })}
                        className="px-2 py-1 rounded-lg text-[10px] bg-white/5 hover:bg-cyan-500/20 border border-white/10 text-slate-300 transition font-mono"
                        dir="ltr"
                      >
                        {tpl}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">آیدی سرور گروپ‌های استاف (با کاما جدا کنید، مثال: 6,7)</label>
                  <input
                    type="text"
                    value={(editCfg.staffGroupIds || []).join(',')}
                    onChange={(e) =>
                      setEditCfg({
                        ...editCfg,
                        staffGroupIds: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                      })
                    }
                    className="glass-input w-full"
                  />
                </div>
                <div className="flex flex-wrap gap-4 text-xs text-slate-300">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={editCfg.excludeQueries ?? true} onChange={(e) => setEditCfg({ ...editCfg, excludeQueries: e.target.checked })} />
                    حذف Queryها
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={editCfg.excludeMusicBots ?? true} onChange={(e) => setEditCfg({ ...editCfg, excludeMusicBots: e.target.checked })} />
                    حذف موزیک‌بات‌ها
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={editCfg.excludeAfkStaff ?? true} onChange={(e) => setEditCfg({ ...editCfg, excludeAfkStaff: e.target.checked })} />
                    حذف استاف AFK
                  </label>
                </div>
              </div>
            )}

            {/* AUTOMATION / FLOW SETTINGS */}
            {editingBot.type === 'automation' && (
              <div className="space-y-4 border-t border-slate-800 pt-4">
                {/* Support Poke Section */}
                {(editCfg.flowType === 'support_poke' || editCfg.flowType === 'combined' || (!editCfg.flowType && editCfg.supportPokeEnabled)) && (
                <div className="p-4 rounded-xl bg-slate-950/60 border border-white/[0.07] space-y-3">
                  <label className="flex items-center justify-between text-sm font-semibold text-rose-300">
                    <span>پوک استاف هنگام ورود کاربر به چنل ساپورت</span>
                    <input
                      type="checkbox"
                      checked={Boolean(editCfg.supportPokeEnabled)}
                      onChange={(e) => setEditCfg({ ...editCfg, supportPokeEnabled: e.target.checked })}
                    />
                  </label>
                  {editCfg.supportPokeEnabled && (
                    <div className="space-y-2.5 text-xs">
                      <input
                        type="text"
                        value={(editCfg.supportChannelIds || []).join(',')}
                        onChange={(e) =>
                          setEditCfg({
                            ...editCfg,
                            supportChannelIds: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                          })
                        }
                        placeholder="آیدی چنل‌های ساپورت (مثلاً 5,6,12)"
                        className="glass-input w-full"
                      />
                      <input
                        type="text"
                        value={(editCfg.staffGroupIds || []).join(',')}
                        onChange={(e) =>
                          setEditCfg({
                            ...editCfg,
                            staffGroupIds: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                          })
                        }
                        placeholder="آیدی گروه‌های استاف جهت پوک (مثلاً 6,7)"
                        className="glass-input w-full"
                      />
                      <input
                        type="text"
                        value={editCfg.pokeMessage || ''}
                        onChange={(e) => setEditCfg({ ...editCfg, pokeMessage: e.target.value })}
                        placeholder="متن پوک: 🔔 کاربر {nickname} در چنل {channel} منتظر است!"
                        className="glass-input w-full"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={editCfg.pokeNotifyMode || 'poke'}
                          onChange={(e) => setEditCfg({ ...editCfg, pokeNotifyMode: e.target.value })}
                          className="glass-input"
                        >
                          <option value="poke">فقط Poke</option>
                          <option value="message">فقط پیام خصوصی</option>
                          <option value="both">هر دو (Poke + پیام)</option>
                        </select>
                        <input
                          type="number"
                          value={editCfg.pokeCooldownSec ?? 30}
                          onChange={(e) => setEditCfg({ ...editCfg, pokeCooldownSec: Number(e.target.value) })}
                          placeholder="کول‌داون (ثانیه)"
                          className="glass-input"
                        />
                      </div>
                    </div>
                  )}
                </div>

                )}

                {/* Welcome + Welcome Audio Section */}
                {(editCfg.flowType === 'welcome' || editCfg.flowType === 'combined' || (!editCfg.flowType && editCfg.welcomeEnabled)) && (
                <div className="p-4 rounded-xl bg-slate-950/60 border border-white/[0.07] space-y-3">
                  <label className="flex items-center justify-between text-sm font-semibold text-violet-300">
                    <span>بات ولکام + پخش موزیک خوشامدگویی</span>
                    <input
                      type="checkbox"
                      checked={Boolean(editCfg.welcomeEnabled)}
                      onChange={(e) => setEditCfg({ ...editCfg, welcomeEnabled: e.target.checked })}
                    />
                  </label>
                  {editCfg.welcomeEnabled && (
                    <div className="space-y-2.5 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={editCfg.welcomeBotNickname || ''}
                          onChange={(e) => setEditCfg({ ...editCfg, welcomeBotNickname: e.target.value })}
                          placeholder="نام بات ولکام در سرور (مثال: Jacob Welcome)"
                          className="glass-input w-full"
                        />
                        <input
                          type="text"
                          value={editCfg.welcomeServerAddress || ''}
                          onChange={(e) => setEditCfg({ ...editCfg, welcomeServerAddress: e.target.value })}
                          placeholder="آدرس و پورت ویس (92.114.50.45:9988)"
                          className="glass-input w-full font-mono"
                          dir="ltr"
                        />
                      </div>
                      <input
                        type="text"
                        value={editCfg.welcomeMessage || ''}
                        onChange={(e) => setEditCfg({ ...editCfg, welcomeMessage: e.target.value })}
                        placeholder="متن پیام ولکام ({nickname})"
                        className="glass-input w-full"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={editCfg.welcomeMode || 'poke'}
                          onChange={(e) => setEditCfg({ ...editCfg, welcomeMode: e.target.value })}
                          className="glass-input"
                        >
                          <option value="poke">Poke</option>
                          <option value="message">پیام خصوصی</option>
                          <option value="both">هر دو</option>
                        </select>
                        <select
                          value={editCfg.welcomeChannelId || ''}
                          onChange={(e) => setEditCfg({ ...editCfg, welcomeChannelId: e.target.value })}
                          className="glass-input"
                        >
                          <option value="">همه چنل‌های ورودی</option>
                          {channels.map((c) => (
                            <option key={c.cid} value={c.cid}>چنل #{c.cid} — {c.channel_name}</option>
                          ))}
                        </select>
                      </div>

                      <label className="flex items-center gap-2 pt-2 text-cyan-300">
                        <input
                          type="checkbox"
                          checked={Boolean(editCfg.welcomeMusicEnabled)}
                          onChange={(e) => setEditCfg({ ...editCfg, welcomeMusicEnabled: e.target.checked })}
                        />
                        پخش موزیک ولکام (از پلی‌لیست، رادیو یا موزیک آپلودشده)
                      </label>

                      {editCfg.welcomeMusicEnabled && (
                        <div className="space-y-2 ps-4 border-s-2 border-cyan-500/40">
                          <select
                            value={editCfg.welcomeMusicBotId || ''}
                            onChange={(e) => setEditCfg({ ...editCfg, welcomeMusicBotId: e.target.value })}
                            className="glass-input w-full"
                          >
                            <option value="">پخش مستقیم از خود بات فیزیکی ولکام</option>
                            {musicBots.map((mb) => (
                              <option key={mb.id} value={mb.id}>{mb.name}</option>
                            ))}
                          </select>

                          <select
                            value={editCfg.welcomeAudioSource || 'playlist'}
                            onChange={(e) => setEditCfg({ ...editCfg, welcomeAudioSource: e.target.value })}
                            className="glass-input w-full"
                          >
                            <option value="playlist">پخش از پلی‌لیست</option>
                            <option value="radio">پخش از ایستگاه رادیو</option>
                            <option value="upload">پخش موزیک داخلی آپلودشده</option>
                          </select>

                          {editCfg.welcomeAudioSource === 'playlist' && (
                            <select
                              value={editCfg.welcomePlaylistId || ''}
                              onChange={(e) => setEditCfg({ ...editCfg, welcomePlaylistId: e.target.value })}
                              className="glass-input w-full"
                            >
                              {playlists.map((p) => (
                                <option key={p.id} value={p.id}>{p.name}</option>
                              ))}
                            </select>
                          )}

                          {editCfg.welcomeAudioSource === 'radio' && (
                            <select
                              value={editCfg.welcomeRadioUrl || ''}
                              onChange={(e) => setEditCfg({ ...editCfg, welcomeRadioUrl: e.target.value })}
                              className="glass-input w-full"
                            >
                              <option value="">انتخاب ایستگاه رادیو...</option>
                              {radios.map((r) => (
                                <option key={r.id} value={r.url}>{r.name} ({r.bitrate})</option>
                              ))}
                            </select>
                          )}

                          {editCfg.welcomeAudioSource === 'upload' && (
                            <select
                              value={editCfg.welcomeAudioUrl || ''}
                              onChange={(e) => setEditCfg({ ...editCfg, welcomeAudioUrl: e.target.value })}
                              className="glass-input w-full"
                            >
                              <option value="">انتخاب فایل صوتی آپلودشده...</option>
                              {audioFiles.map((f) => (
                                <option key={f.id} value={`${window.location.origin}/api/music/stream/${f.filename}`}>
                                  {f.original_name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                )}

                {/* AFK Mover Section */}
                {(editCfg.flowType === 'afk_mover' || editCfg.flowType === 'combined' || (!editCfg.flowType && editCfg.afkMoverEnabled)) && (
                <div className="p-4 rounded-xl bg-slate-950/60 border border-white/[0.07] space-y-2.5">
                  <label className="flex items-center justify-between text-sm font-semibold text-indigo-300">
                    <span>انتقال خودکار کاربران AFK</span>
                    <input
                      type="checkbox"
                      checked={Boolean(editCfg.afkMoverEnabled)}
                      onChange={(e) => setEditCfg({ ...editCfg, afkMoverEnabled: e.target.checked })}
                    />
                  </label>
                  {editCfg.afkMoverEnabled && (
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <select
                        value={editCfg.afkChannelId || ''}
                        onChange={(e) => setEditCfg({ ...editCfg, afkChannelId: e.target.value })}
                        className="glass-input"
                      >
                        {channels.map((c) => (
                          <option key={c.cid} value={c.cid}>#{c.cid} — {c.channel_name}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        value={editCfg.afkMaxIdleMinutes ?? 15}
                        onChange={(e) => setEditCfg({ ...editCfg, afkMaxIdleMinutes: Number(e.target.value) })}
                        placeholder="حداکثر بیکاری (دقیقه)"
                        className="glass-input"
                      />
                    </div>
                  )}
                </div>

                )}

                {/* Temporary Channel Creator Section */}
                {(editCfg.flowType === 'temp_channel' || editCfg.flowType === 'combined' || (!editCfg.flowType && editCfg.tempChannelEnabled)) && (
                <div className="p-4 rounded-xl bg-slate-950/60 border border-white/[0.07] space-y-2.5">
                  <label className="flex items-center justify-between text-sm font-semibold text-teal-300">
                    <span>{isFa ? 'بات ساخت چنل موقت' : 'Temp Channel Bot'} (ساب‌چنل + پسورد + ادمین چنل)</span>
                    <input
                      type="checkbox"
                      checked={Boolean(editCfg.tempChannelEnabled)}
                      onChange={(e) => setEditCfg({ ...editCfg, tempChannelEnabled: e.target.checked })}
                    />
                  </label>
                  {editCfg.tempChannelEnabled && (
                    <div className="space-y-2.5 text-xs">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-slate-400 mb-1">چنل لابی / تریگر ساخت چنل</label>
                          <select
                            value={editCfg.tempTriggerChannelId || ''}
                            onChange={(e) => setEditCfg({ ...editCfg, tempTriggerChannelId: e.target.value })}
                            className="glass-input w-full"
                          >
                            {channels.map((c) => (
                              <option key={c.cid} value={c.cid}>#{c.cid} — {c.channel_name}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">قالب نام ساب‌چنل ({'{username}'})</label>
                          <input
                            type="text"
                            value={editCfg.tempNameTemplate || '🔒 {username}'}
                            onChange={(e) => setEditCfg({ ...editCfg, tempNameTemplate: e.target.value })}
                            className="glass-input w-full"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-2">
                        <div>
                          <label className="block text-slate-400 mb-1">طول رمز</label>
                          <input
                            type="number"
                            min={4}
                            max={16}
                            value={editCfg.tempPasswordLength ?? 6}
                            onChange={(e) => setEditCfg({ ...editCfg, tempPasswordLength: Number(e.target.value) })}
                            className="glass-input w-full"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">نوع رمز</label>
                          <select
                            value={editCfg.tempPasswordMode || 'numeric'}
                            onChange={(e) => setEditCfg({ ...editCfg, tempPasswordMode: e.target.value })}
                            className="glass-input w-full"
                          >
                            <option value="numeric">عددی</option>
                            <option value="alphanumeric">حروف و عدد</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">Channel Admin ID</label>
                          <input
                            type="text"
                            value={editCfg.tempAdminGroupId || '5'}
                            onChange={(e) => setEditCfg({ ...editCfg, tempAdminGroupId: e.target.value })}
                            className="glass-input w-full font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">حذف خودکار (دقیقه)</label>
                          <input
                            type="number"
                            min={1}
                            value={editCfg.tempEmptyDeleteMinutes ?? 10}
                            onChange={(e) => setEditCfg({ ...editCfg, tempEmptyDeleteMinutes: Number(e.target.value) })}
                            className="glass-input w-full"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-slate-400 mb-1">
                          متن پیام خصوصی به کاربر (متغیرها: {'{username}'}, {'{channel}'}, {'{password}'}, {'{minutes}'})
                        </label>
                        <textarea
                          rows={4}
                          value={editCfg.tempPmTemplate || ''}
                          onChange={(e) => setEditCfg({ ...editCfg, tempPmTemplate: e.target.value })}
                          className="glass-input w-full"
                        />
                      </div>
                    </div>
                  )}
                </div>
                )}

                {/* Temporary Personal Music Bot Wizard Section */}
                {(editCfg.flowType === 'temp_music_bot' || editCfg.flowType === 'combined' || editCfg.tempMusicBotEnabled) && (
                <div className="p-4 rounded-xl bg-fuchsia-500/10 border border-fuchsia-500/25 space-y-3 text-xs">
                  <label className="flex items-center justify-between font-medium text-fuchsia-300">
                    <span>{isFa ? 'بات ساخت موزیک‌بات شخصی موقت (پیوی + حذف خودکار)' : 'Temp Personal Music Bot Wizard'}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(editCfg.tempMusicBotEnabled)}
                      onChange={(e) => setEditCfg({ ...editCfg, tempMusicBotEnabled: e.target.checked })}
                    />
                  </label>
                  {editCfg.tempMusicBotEnabled && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-400 mb-1">
                          {isFa ? 'چنل ورودی (کاربر اینجا می‌نشیند)' : 'Trigger Channel'}
                        </label>
                        <select
                          value={editCfg.tempMusicTriggerChannelId || ''}
                          onChange={(e) => setEditCfg({ ...editCfg, tempMusicTriggerChannelId: e.target.value })}
                          className="glass-input w-full"
                        >
                          {channels.map((c) => (
                            <option key={c.cid} value={c.cid}>#{c.cid} — {c.channel_name}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">
                          {isFa ? 'حداکثر مدت اعتبار (دقیقه، سقف ۶۰)' : 'Max Duration (min, cap 60)'}
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={Math.min(60, editCfg.tempMusicMaxMinutes ?? 60)}
                          onChange={(e) =>
                            setEditCfg({
                              ...editCfg,
                              tempMusicMaxMinutes: Math.max(1, Math.min(60, Number(e.target.value) || 60)),
                            })
                          }
                          className="glass-input w-full"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-slate-400 mb-1">
                          {isFa
                            ? 'آیدی رول (Server Group) موزیک‌بات (به همه بات‌های موقت داده می‌شود)'
                            : 'MusicBot Server Group ID (assigned to every created bot)'}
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
                    </div>
                  )}
                </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-3 pt-4 border-t border-white/[0.07]">
              <button onClick={() => setEditingBot(null)} className="btn-secondary text-sm">{isFa ? 'انصراف' : 'Cancel'}</button>
              <button onClick={saveEditor} className="btn-primary text-sm flex items-center gap-2">
                <Save className="w-4 h-4" />
                {isFa ? 'ذخیره تنظیمات' : 'Save Settings'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
