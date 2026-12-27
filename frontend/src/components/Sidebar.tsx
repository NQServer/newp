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
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import { Lang, translations } from '../i18n/translations';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  lang: Lang;
  connected: boolean;
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  mobileOpen: boolean;
  setMobileOpen: (v: boolean) => void;
  onLogout: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  lang,
  connected,
  collapsed,
  setCollapsed,
  mobileOpen,
  setMobileOpen,
  onLogout,
}) => {
  const t = translations[lang];
  const isFa = lang === 'fa';

  const items = [
    { id: 'dashboard', label: t.nav.dashboard, icon: LayoutDashboard },
    { id: 'musicBots', label: t.nav.musicBots, icon: Disc3 },
    { id: 'flows', label: t.nav.flows, icon: Workflow },
    { id: 'mediaLibrary', label: t.nav.mediaLibrary, icon: ListMusic },
    { id: 'server', label: t.nav.server, icon: Network },
    { id: 'settings', label: t.nav.settings, icon: Settings },
  ];

  const handleSelect = (id: string) => {
    setActiveTab(id);
    setMobileOpen(false);
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        className={`fixed lg:sticky top-0 z-50 lg:z-20 h-screen shrink-0 border-e glass-surface flex flex-col justify-between transition-all duration-300 ${
          collapsed ? 'w-[76px] p-2.5' : 'w-64 p-4'
        } ${
          mobileOpen
            ? 'translate-x-0'
            : isFa
            ? 'translate-x-full lg:translate-x-0'
            : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="space-y-5">
          {/* Brand + Collapse Toggle */}
          <div className={`flex items-center ${collapsed ? 'flex-col gap-2 py-2' : 'justify-between px-1 py-2'}`}>
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 shrink-0 rounded-2xl bg-gradient-to-br from-cyan-400 via-sky-500 to-violet-600 flex items-center justify-center shadow-lg shadow-cyan-500/25">
                <Radio className="w-5 h-5 text-white" />
              </div>
              {!collapsed && (
                <div className="min-w-0">
                  <h1 className="font-bold text-base tracking-tight text-white truncate">{t.brand}</h1>
                  <p className="text-[11px] text-slate-400 truncate">TeaSpeak Suite</p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setCollapsed(!collapsed)}
              className="hidden lg:flex p-1.5 rounded-xl hover:bg-white/10 text-slate-400 hover:text-white transition"
              title={collapsed ? (isFa ? 'باز کردن منو' : 'Expand sidebar') : isFa ? 'جمع کردن منو' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="lg:hidden p-1.5 rounded-xl hover:bg-white/10 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Navigation */}
          <nav className="space-y-1.5">
            {items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleSelect(item.id)}
                  title={collapsed ? item.label : undefined}
                  className={`w-full flex items-center rounded-2xl text-sm font-medium transition-all ${
                    collapsed ? 'justify-center p-3' : 'gap-3 px-3.5 py-2.5'
                  } ${
                    isActive
                      ? 'bg-gradient-to-r from-cyan-500/25 via-sky-500/15 to-violet-500/10 text-cyan-300 border border-cyan-400/35 shadow-sm'
                      : 'text-slate-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
                  }`}
                >
                  <Icon className={`w-[18px] h-[18px] shrink-0 ${isActive ? 'text-cyan-400' : ''}`} />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Footer Status & Logout */}
        <div className="space-y-2.5 pt-3 border-t border-white/10">
          <div
            title={connected ? t.status.connected : t.status.disconnected}
            className={`flex items-center rounded-2xl text-xs font-medium border ${
              collapsed ? 'justify-center p-2.5' : 'gap-2.5 px-3 py-2'
            } ${
              connected
                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                : 'bg-rose-500/10 text-rose-400 border-rose-500/25'
            }`}
          >
            <span
              className={`w-2 h-2 shrink-0 rounded-full ${
                connected ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
              }`}
            />
            {!collapsed && (
              <span className="truncate">{connected ? t.status.connected : t.status.disconnected}</span>
            )}
          </div>

          <button
            onClick={onLogout}
            title={collapsed ? t.common.logout : undefined}
            className={`w-full flex items-center rounded-2xl text-xs font-medium text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition ${
              collapsed ? 'justify-center p-2.5' : 'gap-2.5 px-3 py-2'
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>{t.common.logout}</span>}
          </button>
        </div>
      </aside>
    </>
  );
};
