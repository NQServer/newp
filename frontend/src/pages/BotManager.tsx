import React, { useState } from 'react';
import { Bot, Plus, Play, Square, Trash2, Clock, Users, Music, Shield } from 'lucide-react';
import { api } from '../lib/api';
import { Lang, translations } from '../i18n/translations';

interface BotManagerProps {
  lang: Lang;
  bots: any[];
  channels: any[];
  onRefresh: () => void;
  onToggleBot: (bot: any) => void;
}

export const BotManager: React.FC<BotManagerProps> = ({
  lang,
  bots,
  channels,
  onRefresh,
  onToggleBot,
}) => {
  const t = translations[lang];
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<'clock' | 'count' | 'music' | 'automation'>('clock');
  const [channelId, setChannelId] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const defaultConfigs: Record<string, any> = {
      clock: {
        channelId,
        template: '🕒 {time} | 📅 {shamsi}',
        timezone: 'Asia/Tehran',
        calendar: 'jalali',
        use24Hour: true,
        persianDigits: true,
        intervalSec: 15,
      },
      count: {
        channelId,
        template: '👥 آنلاین: {online}/{max}',
        excludeQueries: true,
        excludeMusicBots: true,
        staffGroupIds: [],
        intervalSec: 15,
      },
      music: {
        channelId,
        nickname: name || 'TeaMusic',
        volume: 50,
        mode: 'voice',
        autoDjEnabled: true,
        autoDjPlaylistId: 'pl_autodj_default',
        autoPauseWhenEmpty: true,
        autoResumeOnJoin: true,
        chatCommandsEnabled: true,
        commandPrefix: '!',
        shuffle: true,
        repeat: 'all',
        intervalSec: 10,
      },
      automation: {
        welcomeEnabled: true,
        welcomeMode: 'poke',
        welcomeMessage: 'خوش آمدید {nickname}!',
        afkMoverEnabled: false,
        afkChannelId: channelId,
        afkMaxIdleMinutes: 15,
        ignoreGroupIds: [],
        intervalSec: 30,
      },
    };

    await api('/bots', {
      method: 'POST',
      body: JSON.stringify({ name, type, config: defaultConfigs[type], enabled: false }),
    });
    setName('');
    setShowCreate(false);
    onRefresh();
  };

  const handleDelete = async (id: string) => {
    await api(`/bots/${id}`, { method: 'DELETE' });
    onRefresh();
  };

  const typeMeta: Record<string, { label: string; icon: any; color: string }> = {
    clock: { label: t.bots.typeClock, icon: Clock, color: 'text-amber-400 bg-amber-500/15' },
    count: { label: t.bots.typeCount, icon: Users, color: 'text-cyan-400 bg-cyan-500/15' },
    music: { label: t.bots.typeMusic, icon: Music, color: 'text-violet-400 bg-violet-500/15' },
    automation: { label: t.bots.typeAutomation, icon: Shield, color: 'text-emerald-400 bg-emerald-500/15' },
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-white">{t.bots.title}</h3>
        <button onClick={() => setShowCreate(!showCreate)} className="btn-primary flex items-center gap-2 text-sm">
          <Plus className="w-4 h-4" />
          {t.bots.createBot}
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="glass-card rounded-2xl p-5 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">نام بات</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: ساعت سرور"
              className="glass-input w-full"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">نوع بات</label>
            <select value={type} onChange={(e) => setType(e.target.value as any)} className="glass-input w-full">
              <option value="clock">{t.bots.typeClock}</option>
              <option value="count">{t.bots.typeCount}</option>
              <option value="music">{t.bots.typeMusic}</option>
              <option value="automation">{t.bots.typeAutomation}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">{t.common.channel}</label>
            <select value={channelId} onChange={(e) => setChannelId(e.target.value)} className="glass-input w-full">
              <option value="">انتخاب چنل...</option>
              {channels.map((ch) => (
                <option key={ch.cid} value={ch.cid}>
                  #{ch.cid} — {ch.channel_name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <button type="submit" className="btn-primary flex-1 text-sm">{t.common.save}</button>
            <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary text-sm">{t.common.cancel}</button>
          </div>
        </form>
      )}

      {bots.length === 0 ? (
        <div className="glass-card rounded-2xl p-12 text-center text-slate-400">
          <Bot className="w-12 h-12 mx-auto mb-3 text-slate-600" />
          <p>{t.bots.noBots}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {bots.map((bot) => {
            const meta = typeMeta[bot.type] || typeMeta.clock;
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
                    {t.status[bot.status as 'running' | 'stopped' | 'error'] || bot.status}
                  </span>
                </div>

                {bot.last_error && (
                  <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg p-2">
                    {bot.last_error}
                  </p>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
                  <button
                    onClick={() => onToggleBot(bot)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition ${
                      bot.enabled
                        ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                        : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    }`}
                  >
                    {bot.enabled ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {bot.enabled ? t.bots.stop : t.bots.start}
                  </button>

                  <button
                    onClick={() => handleDelete(bot.id)}
                    className="p-2 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
                    title={t.bots.delete}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
