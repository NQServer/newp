import React from 'react';
import { Globe, RefreshCw, Sparkles } from 'lucide-react';
import { Lang, translations } from '../i18n/translations';

interface TopbarProps {
  title: string;
  lang: Lang;
  setLang: (l: Lang) => void;
  onRefresh: () => void;
  serverName?: string;
}

export const Topbar: React.FC<TopbarProps> = ({
  title,
  lang,
  setLang,
  onRefresh,
  serverName,
}) => {
  const t = translations[lang];

  return (
    <header className="h-16 border-b border-slate-800/80 bg-slate-950/60 backdrop-blur-xl px-6 flex items-center justify-between">
      <div className="flex items-center gap-3">
        <h2 className="text-lg font-semibold text-white">{title}</h2>
        {serverName && (
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-slate-800/80 text-cyan-300 border border-slate-700/80">
            <Sparkles className="w-3 h-3" />
            {serverName}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2.5">
        <button
          onClick={onRefresh}
          className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 transition"
          title={t.common.refresh}
        >
          <RefreshCw className="w-4 h-4" />
        </button>

        <button
          onClick={() => setLang(lang === 'fa' ? 'en' : 'fa')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs font-medium text-slate-200 hover:border-cyan-500/50 transition"
        >
          <Globe className="w-3.5 h-3.5 text-cyan-400" />
          <span>{lang === 'fa' ? 'EN' : 'فارسی'}</span>
        </button>
      </div>
    </header>
  );
};
