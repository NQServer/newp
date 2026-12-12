import React from 'react';
import {
  LayoutDashboard,
  Workflow,
  Disc3,
  ListMusic,
  Network,
  Settings,
  LogOut,
  Radio,
} from 'lucide-react';
import { Lang, translations } from '../i18n/translations';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  lang: Lang;
  connected: boolean;
  onLogout: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  lang,
  connected,
  onLogout,
}) => {
  const t = translations[lang];

  const items = [
    { id: 'dashboard', label: t.nav.dashboard, icon: LayoutDashboard },
    { id: 'flows', label: t.nav.flows, icon: Workflow },
    { id: 'musicBots', label: t.nav.musicBots, icon: Disc3 },
    { id: 'mediaLibrary', label: t.nav.mediaLibrary, icon: ListMusic },
    { id: 'server', label: t.nav.server, icon: Network },
    { id: 'settings', label: t.nav.settings, icon: Settings },
  ];

  return (
    <aside className="w-64 shrink-0 border-e border-slate-800/80 bg-slate-950/80 backdrop-blur-xl flex flex-col justify-between p-4">
      <div>
        <div className="flex items-center gap-3 px-2 py-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500 to-violet-600 flex items-center justify-center shadow-lg shadow-cyan-500/25">
            <Radio className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="font-bold text-lg tracking-tight text-white">{t.brand}</h1>
            <p className="text-[11px] text-slate-400">TeaSpeak Bot Suite</p>
          </div>
        </div>

        <nav className="space-y-1.5">
          {items.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${
                  isActive
                    ? 'bg-gradient-to-r from-cyan-500/20 to-blue-600/10 text-cyan-300 border border-cyan-500/30 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/70'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-cyan-400' : ''}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 pt-4 border-t border-slate-800/80">
        <div
          className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium border ${
            connected
              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
              : 'bg-rose-500/10 text-rose-300 border-rose-500/25'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              connected ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
            }`}
          />
          <span>{connected ? t.status.connected : t.status.disconnected}</span>
        </div>

        <button
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition"
        >
          <LogOut className="w-4 h-4" />
          <span>{t.common.logout}</span>
        </button>
      </div>
    </aside>
  );
};
