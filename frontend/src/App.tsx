import React, { useEffect, useState } from 'react';
import { api, createWebSocket, getToken, setToken } from './lib/api';
import { Lang, translations } from './i18n/translations';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { FlowsManager } from './pages/FlowsManager';
import { MusicBotsPage } from './pages/MusicBotsPage';
import { MediaLibraryPage } from './pages/MediaLibraryPage';
import { ServerTree } from './pages/ServerTree';
import { Settings } from './pages/Settings';
import { PublicBotPlayerPage } from './pages/PublicBotPlayerPage';

export type PanelTheme = 'light' | 'dark' | 'night';

export function App() {
  const [authed, setAuthed] = useState(Boolean(getToken()));
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('panel_lang') === 'fa' ? 'fa' : 'en'));
  const [theme, setTheme] = useState<PanelTheme>(() => {
    const saved = localStorage.getItem('panel_theme');
    return saved === 'light' || saved === 'night' ? saved : 'dark';
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    () => localStorage.getItem('panel_sidebar_collapsed') === '1'
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('dashboard');

  const [connected, setConnected] = useState(false);
  const [serverInfo, setServerInfo] = useState<any>(null);
  const [channels, setChannels] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [bots, setBots] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);

  useEffect(() => {
    localStorage.setItem('panel_lang', lang);
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    localStorage.setItem('panel_theme', theme);
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('panel_sidebar_collapsed', sidebarCollapsed ? '1' : '0');
  }, [sidebarCollapsed]);

  const loadAll = async () => {
    if (!getToken()) return;
    try {
      const [botsRes, logsRes, infoRes] = await Promise.all([
        api('/bots'),
        api('/bots/logs'),
        api('/server/info'),
      ]);
      setBots(botsRes.bots || []);
      setLogs(logsRes.logs || []);
      setConnected(Boolean(infoRes.connected && infoRes.info));
      setServerInfo(infoRes.info);

      if (infoRes.connected && infoRes.info) {
        const [chRes, clRes] = await Promise.all([
          api('/server/channels').catch(() => ({ channels: [] })),
          api('/server/clients').catch(() => ({ clients: [] })),
        ]);
        setChannels(chRes.channels || []);
        setClients(clRes.clients || []);
      }
    } catch {
      setAuthed(Boolean(getToken()));
    }
  };

  useEffect(() => {
    if (!authed) return;
    loadAll();
    const ws = createWebSocket((msg) => {
      if (msg.type === 'bot_log') {
        setLogs((prev) => [msg.data, ...prev].slice(0, 100));
      } else if (msg.type === 'bot_update') {
        api('/bots').then((r) => setBots(r.bots || [])).catch(() => {});
      } else if (msg.type === 'teaspeak_status') {
        setConnected(Boolean(msg.data?.connected));
      }
    });
    const timer = setInterval(loadAll, 20000);
    return () => {
      ws.close();
      clearInterval(timer);
    };
  }, [authed]);

  const handleToggleBot = async (bot: any) => {
    await api(`/bots/${bot.id}/${bot.enabled ? 'stop' : 'start'}`, { method: 'POST' });
    loadAll();
  };

  const playerMatch = window.location.pathname.match(/^\/player\/([^/]+)/);
  if (playerMatch) {
    return <PublicBotPlayerPage slug={decodeURIComponent(playerMatch[1])} lang={lang} setLang={setLang} />;
  }

  if (!authed) {
    return <Login lang={lang} setLang={setLang} onSuccess={() => setAuthed(true)} />;
  }

  const t = translations[lang];
  const titles: Record<string, string> = {
    dashboard: t.nav.dashboard,
    flows: t.nav.flows,
    musicBots: t.nav.musicBots,
    mediaLibrary: t.nav.mediaLibrary,
    server: t.nav.server,
    settings: t.nav.settings,
  };

  return (
    <div className="min-h-screen flex">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        lang={lang}
        connected={connected}
        collapsed={sidebarCollapsed}
        setCollapsed={setSidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        setMobileOpen={setMobileMenuOpen}
        onLogout={() => {
          setToken(null);
          setAuthed(false);
        }}
      />
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        <Topbar
          title={titles[activeTab] || t.brand}
          lang={lang}
          setLang={setLang}
          theme={theme}
          setTheme={setTheme}
          onRefresh={loadAll}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          serverName={serverInfo?.virtualserver_name}
        />
        <main className="flex-1 p-4 sm:p-6">
          <div className="max-w-[1440px] mx-auto">
            {activeTab === 'dashboard' && (
              <Dashboard
                lang={lang}
                serverInfo={serverInfo}
                bots={bots}
                logs={logs}
                onToggleBot={handleToggleBot}
              />
            )}
            {activeTab === 'flows' && (
              <FlowsManager
                lang={lang}
                bots={bots}
                channels={channels}
                onRefresh={loadAll}
                onToggleBot={handleToggleBot}
              />
            )}
            {activeTab === 'musicBots' && (
              <MusicBotsPage
                lang={lang}
                bots={bots}
                channels={channels}
                onRefresh={loadAll}
                onToggleBot={handleToggleBot}
              />
            )}
            {activeTab === 'mediaLibrary' && <MediaLibraryPage lang={lang} bots={bots} />}
            {activeTab === 'server' && (
              <ServerTree lang={lang} channels={channels} clients={clients} onRefresh={loadAll} />
            )}
            {activeTab === 'settings' && <Settings lang={lang} onRefresh={loadAll} />}
          </div>
        </main>
      </div>
    </div>
  );
}

export default App;
