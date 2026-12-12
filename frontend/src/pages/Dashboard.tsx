import React from 'react';
import { Users, Hash, Bot, Clock, Activity, Play, Square, Terminal } from 'lucide-react';
import { Lang, translations } from '../i18n/translations';

interface DashboardProps {
  lang: Lang;
  serverInfo: any;
  bots: any[];
  logs: any[];
  onToggleBot: (bot: any) => void;
}

function formatUptime(sec: number): string {
  if (!sec) return '0m';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return [d ? `${d}d` : '', h ? `${h}h` : '', `${m}m`].filter(Boolean).join(' ');
}

export const Dashboard: React.FC<DashboardProps> = ({
  lang,
  serverInfo,
  bots,
  logs,
  onToggleBot,
}) => {
  const t = translations[lang];

  const online = serverInfo
    ? Math.max(0, (serverInfo.virtualserver_clientsonline || 0) - (serverInfo.virtualserver_queryclientsonline || 0))
    : 0;
  const maxClients = serverInfo?.virtualserver_maxclients || 0;
  const activeBots = bots.filter((b) => b.status === 'running').length;

  const cards = [
    {
      label: t.dashboard.onlineUsers,
      value: serverInfo ? `${online} / ${maxClients}` : '—',
      icon: Users,
      accent: 'from-cyan-500/20 to-blue-600/20 text-cyan-400 border-cyan-500/30',
    },
    {
      label: t.dashboard.channels,
      value: serverInfo?.virtualserver_channelsonline ?? '—',
      icon: Hash,
      accent: 'from-violet-500/20 to-purple-600/20 text-violet-400 border-violet-500/30',
    },
    {
      label: t.dashboard.activeBots,
      value: `${activeBots} / ${bots.length}`,
      icon: Bot,
      accent: 'from-emerald-500/20 to-teal-600/20 text-emerald-400 border-emerald-500/30',
    },
    {
      label: t.dashboard.uptime,
      value: serverInfo ? formatUptime(serverInfo.virtualserver_uptime) : '—',
      icon: Clock,
      accent: 'from-amber-500/20 to-orange-600/20 text-amber-400 border-amber-500/30',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {cards.map((c, idx) => {
          const Icon = c.icon;
          return (
            <div key={idx} className="glass-card rounded-2xl p-5 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-400 mb-1">{c.label}</p>
                <p className="text-2xl font-bold text-white">{c.value}</p>
              </div>
              <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br border flex items-center justify-center ${c.accent}`}>
                <Icon className="w-6 h-6" />
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="glass-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-400" />
              {t.dashboard.serverHealth}
            </h3>
            <span className="text-xs text-slate-400">{serverInfo?.virtualserver_version || 'TeaSpeak'}</span>
          </div>

          <div className="space-y-3 text-sm">
            <div className="flex justify-between py-2 border-b border-slate-800/70">
              <span className="text-slate-400">{t.dashboard.ping}</span>
              <span className="text-emerald-400 font-medium">
                {serverInfo ? `${Number(serverInfo.virtualserver_total_ping || 0).toFixed(1)} ms` : '—'}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-800/70">
              <span className="text-slate-400">{t.dashboard.packetLoss}</span>
              <span className="text-cyan-300 font-medium">
                {serverInfo ? `${Number(serverInfo.virtualserver_total_packetloss_total || 0).toFixed(2)}%` : '—'}
              </span>
            </div>
          </div>

          <div className="pt-2 space-y-2">
            <p className="text-xs font-medium text-slate-400">{t.dashboard.quickActions}</p>
            {bots.slice(0, 4).map((bot) => (
              <div
                key={bot.id}
                className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/70"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      bot.status === 'running' ? 'bg-emerald-400' : bot.status === 'error' ? 'bg-rose-400' : 'bg-slate-500'
                    }`}
                  />
                  <span className="text-sm text-slate-200">{bot.name}</span>
                </div>
                <button
                  onClick={() => onToggleBot(bot)}
                  className={`p-1.5 rounded-lg transition ${
                    bot.enabled
                      ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                      : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  }`}
                >
                  {bot.enabled ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-2 glass-card rounded-2xl p-5 flex flex-col">
          <h3 className="font-semibold text-white flex items-center gap-2 mb-4">
            <Terminal className="w-4 h-4 text-violet-400" />
            {t.dashboard.liveFeed}
          </h3>
          <div className="flex-1 bg-slate-950/80 rounded-xl border border-slate-800/80 p-3.5 max-h-80 overflow-y-auto space-y-2 font-mono text-xs">
            {logs.length === 0 ? (
              <p className="text-slate-500 text-center py-8">No logs yet...</p>
            ) : (
              logs.map((log, i) => (
                <div key={i} className="flex items-start gap-2.5 text-slate-300">
                  <span className="text-slate-500 shrink-0">
                    {new Date(log.created_at).toLocaleTimeString()}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] uppercase shrink-0 ${
                      log.level === 'error'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-cyan-500/20 text-cyan-300'
                    }`}
                  >
                    {log.level}
                  </span>
                  <span className="break-all">{log.message}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
