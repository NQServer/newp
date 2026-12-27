import React from 'react';
import { Globe, Menu, Moon, RefreshCw, Sparkles, Stars, Sun } from 'lucide-react';
import { Lang, translations } from '../i18n/translations';
import { PanelTheme } from '../App';

interface TopbarProps {
  title: string;
  lang: Lang;
  setLang: (l: Lang) => void;
  theme: PanelTheme;
  setTheme: (th: PanelTheme) => void;
  onRefresh: () => void;
  onOpenMobileMenu: () => void;
  serverName?: string;
}

export const Topbar: React.FC<TopbarProps> = ({
  title,
  lang,
  setLang,
  theme,
  setTheme,
  onRefresh,
  onOpenMobileMenu,
  serverName,
}) => {
  const t = translations[lang];
  const themes: Array<{ id: PanelTheme; label: string; icon: any }> = [
    { id: 'light', label: lang === 'fa' ? 'روشن' : 'Light', icon: Sun },
    { id: 'dark', label: lang === 'fa' ? 'تاریک' : 'Dark', icon: Moon },
    { id: 'night', label: lang === 'fa' ? 'شب' : 'Night', icon: Stars },
  ];

  return (
    <header className="sticky top-0 z-30 h-16 border-b glass-surface px-4 sm:px-6 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden p-2 rounded-xl btn-secondary"
          title="Menu"
        >
          <Menu className="w-4 h-4" />
        </button>
        <h2 className="text-base sm:text-lg font-bold text-white truncate">{title}</h2>
        {serverName && (
          <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full glass-card text-cyan-400 truncate max-w-[220px]">
            <Sparkles className="w-3 h-3 shrink-0" />
            <span className="truncate">{serverName}</span>
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <div className="flex items-center p-1 rounded-xl glass-card gap-0.5">
          {themes.map((item) => {
            const Icon = item.icon;
            const active = theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTheme(item.id)}
                title={item.label}
                className={`px-2 py-1 rounded-lg transition flex items-center gap-1 text-[11px] ${
                  active
                    ? 'bg-gradient-to-r from-cyan-500/30 to-blue-500/20 text-cyan-300 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{item.label}</span>
              </button>
            );
          })}
        </div>

        <button
          onClick={onRefresh}
          className="p-2 rounded-xl btn-secondary"
          title={t.common.refresh}
        >
          <RefreshCw className="w-4 h-4" />
        </button>

        <button
          onClick={() => setLang(lang === 'fa' ? 'en' : 'fa')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl btn-secondary text-xs font-medium"
        >
          <Globe className="w-3.5 h-3.5 text-cyan-400" />
          <span>{lang === 'fa' ? 'EN' : 'فارسی'}</span>
        </button>
      </div>
    </header>
  );
};
