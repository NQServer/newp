import React, { useEffect, useState } from 'react';
import {
  Disc3,
  Lock,
  Play,
  Pause,
  Square,
  SkipForward,
  SkipBack,
  Volume2,
  Music,
  Radio,
  LogOut,
  AlertCircle,
  Languages,
} from 'lucide-react';
import { Lang } from '../i18n/translations';

interface PublicBotPlayerPageProps {
  slug: string;
  lang?: Lang;
  setLang?: (l: Lang) => void;
}

export const PublicBotPlayerPage: React.FC<PublicBotPlayerPageProps> = ({
  slug,
  lang = 'en',
  setLang,
}) => {
  const isFa = lang === 'fa';
  const tokenKey = `player_token_${slug.toLowerCase()}`;
  const [token, setToken] = useState<string>(localStorage.getItem(tokenKey) || '');
  const [info, setInfo] = useState<any>(null);
  const [infoError, setInfoError] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [loading, setLoading] = useState(true);

  const [data, setData] = useState<any>(null);
  const [customUrl, setCustomUrl] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadInfo = async () => {
    try {
      const res = await fetch(`/api/public/player/${encodeURIComponent(slug)}/info`);
      const json = await res.json();
      if (!res.ok) {
        setInfoError(json.error || (isFa ? 'پنل کاربری در دسترس نیست.' : 'User player panel is unavailable.'));
        setLoading(false);
        return;
      }
      setInfo(json);
      if (!json.requiresPassword) {
        await loadState('');
      } else if (token) {
        await loadState(token);
      }
    } catch {
      setInfoError(isFa ? 'خطا در ارتباط با سرور.' : 'Failed to connect to server.');
    } finally {
      setLoading(false);
    }
  };

  const loadState = async (tok: string) => {
    try {
      const headers: Record<string, string> = {};
      if (tok) headers['Authorization'] = `Bearer ${tok}`;
      const res = await fetch(`/api/public/player/${encodeURIComponent(slug)}/state`, { headers });
      if (res.status === 401) {
        localStorage.removeItem(tokenKey);
        setToken('');
        setData(null);
        return;
      }
      const json = await res.json();
      if (res.ok) {
        setData(json);
      }
    } catch {
      // Ignore transient poll errors
    }
  };

  useEffect(() => {
    loadInfo();
  }, [slug]);

  useEffect(() => {
    if (!data) return;
    const t = setInterval(() => loadState(token), 4000);
    return () => clearInterval(t);
  }, [data, token]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setBusy(true);
    try {
      const res = await fetch(`/api/public/player/${encodeURIComponent(slug)}/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error || (isFa ? 'رمز عبور اشتباه است.' : 'Incorrect password.'));
        return;
      }
      localStorage.setItem(tokenKey, json.token);
      setToken(json.token);
      setPassword('');
      await loadState(json.token);
    } catch {
      setAuthError(isFa ? 'خطا در بررسی رمز عبور.' : 'Failed to verify password.');
    } finally {
      setBusy(false);
    }
  };

  const sendControl = async (action: string, payload?: any) => {
    setActionError('');
    setBusy(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`/api/public/player/${encodeURIComponent(slug)}/control`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action, payload }),
      });
      const json = await res.json();
      if (!res.ok) {
        setActionError(json.error || (isFa ? 'خطا در اجرای دستور.' : 'Action failed.'));
        return;
      }
      await loadState(token);
    } catch {
      setActionError(isFa ? 'خطا در ارتباط با سرور.' : 'Server connection error.');
    } finally {
      setBusy(false);
    }
  };

  const logout = () => {
    localStorage.removeItem(tokenKey);
    setToken('');
    setData(null);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#060911] text-slate-300 text-sm" dir={isFa ? 'rtl' : 'ltr'}>
        {isFa ? 'در حال بارگذاری پنل موزیک‌بات...' : 'Loading MusicBot player...'}
      </div>
    );
  }

  if (infoError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#060911] p-4" dir={isFa ? 'rtl' : 'ltr'}>
        <div className="glass-card rounded-2xl p-6 max-w-md w-full text-center space-y-3">
          <AlertCircle className="w-10 h-10 text-rose-400 mx-auto" />
          <h2 className="text-base font-bold text-white">{isFa ? 'خطا در دسترسی' : 'Access Error'}</h2>
          <p className="text-xs text-slate-400">{infoError}</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#060911] p-4" dir={isFa ? 'rtl' : 'ltr'}>
        <form onSubmit={handleAuth} className="glass-card rounded-2xl p-6 max-w-sm w-full space-y-5 relative">
          {setLang && (
            <button
              type="button"
              onClick={() => setLang(isFa ? 'en' : 'fa')}
              className="absolute top-4 end-4 px-2 py-1 rounded-lg bg-slate-800/80 text-[11px] text-slate-300 flex items-center gap-1"
            >
              <Languages className="w-3 h-3" />
              {isFa ? 'EN' : 'FA'}
            </button>
          )}
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center mx-auto text-indigo-300">
              <Lock className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-bold text-white">{info?.botName || 'MusicBot'}</h1>
            <p className="text-xs text-slate-400">
              {isFa ? 'برای کنترل پخش موزیک این بات، رمز عبور را وارد کنید.' : 'Enter the password to control this MusicBot.'}
            </p>
          </div>

          {authError && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs text-center">
              {authError}
            </div>
          )}

          <div>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isFa ? 'رمز عبور پنل...' : 'Player password...'}
              className="glass-input w-full text-center"
              dir="ltr"
              autoFocus
              required
            />
          </div>

          <button type="submit" disabled={busy} className="btn-primary w-full text-sm py-2.5">
            {busy ? (isFa ? 'در حال بررسی...' : 'Verifying...') : isFa ? 'ورود به پنل موزیک' : 'Unlock Player'}
          </button>
        </form>
      </div>
    );
  }

  const st = data.state || {};
  const playlists: any[] = data.playlists || [];
  const radios: any[] = data.radios || [];

  return (
    <div className="min-h-screen bg-[#060911] text-slate-100 p-4 md:p-8" dir={isFa ? 'rtl' : 'ltr'}>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              <Disc3 className={`w-6 h-6 ${st.isPlaying ? 'animate-spin' : ''}`} />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">{data.botName}</h1>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className={`w-2 h-2 rounded-full ${st.connectedToServer ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                <span>{st.connectedToServer ? (isFa ? 'متصل به سرور' : 'Connected') : isFa ? 'متصل نیست' : 'Disconnected'}</span>
                {st.isPlaying && <span className="text-emerald-300">• {isFa ? 'در حال پخش' : 'Playing'}</span>}
                {st.isPaused && <span className="text-amber-300">• {isFa ? 'متوقف موقت' : 'Paused'}</span>}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {setLang && (
              <button
                type="button"
                onClick={() => setLang(isFa ? 'en' : 'fa')}
                className="btn-secondary text-xs flex items-center gap-1"
              >
                <Languages className="w-3.5 h-3.5" />
                {isFa ? 'EN' : 'FA'}
              </button>
            )}
            {info?.requiresPassword && (
              <button onClick={logout} className="btn-secondary text-xs flex items-center gap-1.5">
                <LogOut className="w-3.5 h-3.5" />
                {isFa ? 'خروج' : 'Lock'}
              </button>
            )}
          </div>
        </div>

        {actionError && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs">
            {actionError}
          </div>
        )}

        <div className="glass-card rounded-2xl p-5 space-y-4">
          <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800/80">
            <div className="text-[11px] text-slate-400 mb-0.5">{isFa ? 'در حال پخش:' : 'Now Playing:'}</div>
            <div className="text-sm font-medium text-white truncate">
              {st.currentTrack?.title || (isFa ? 'آهنگی در حال پخش نیست' : 'Nothing playing')}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button onClick={() => sendControl('prev')} disabled={busy} className="btn-secondary p-2.5" title={isFa ? 'قبلی' : 'Previous'}>
                <SkipBack className="w-4 h-4" />
              </button>
              {st.isPlaying ? (
                <button onClick={() => sendControl('pause')} disabled={busy} className="btn-primary px-4 py-2.5 flex items-center gap-1.5 text-xs">
                  <Pause className="w-4 h-4" />
                  {isFa ? 'توقف' : 'Pause'}
                </button>
              ) : (
                <button
                  onClick={() => sendControl(st.isPaused ? 'resume' : 'play')}
                  disabled={busy}
                  className="btn-primary px-4 py-2.5 flex items-center gap-1.5 text-xs"
                >
                  <Play className="w-4 h-4" />
                  {st.isPaused ? (isFa ? 'ادامه' : 'Resume') : isFa ? 'پخش' : 'Play'}
                </button>
              )}
              <button onClick={() => sendControl('stop')} disabled={busy} className="btn-secondary p-2.5" title={isFa ? 'توقف کامل' : 'Stop'}>
                <Square className="w-4 h-4" />
              </button>
              <button onClick={() => sendControl('next')} disabled={busy} className="btn-secondary p-2.5" title={isFa ? 'بعدی' : 'Next'}>
                <SkipForward className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 min-w-[180px]">
              <Volume2 className="w-4 h-4 text-slate-400" />
              <input
                type="range"
                min={0}
                max={100}
                value={st.volume ?? 50}
                onChange={(e) => sendControl('volume', { volume: Number(e.target.value) })}
                className="w-28 accent-indigo-500"
              />
              <span className="text-xs text-slate-300 w-8 text-end">{st.volume ?? 50}%</span>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!customUrl.trim()) return;
              sendControl('play', { url: customUrl.trim(), title: customUrl.trim() });
              setCustomUrl('');
            }}
            className="flex gap-2 pt-2 border-t border-slate-800/70"
          >
            <input
              type="text"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder={isFa ? 'لینک یوتیوب، ساندکلاد یا فایل صوتی را وارد کنید...' : 'Paste YouTube, SoundCloud, or direct audio URL...'}
              className="glass-input flex-1 text-xs"
              dir="ltr"
            />
            <button type="submit" disabled={busy || !customUrl.trim()} className="btn-primary text-xs px-4">
              {isFa ? 'پخش لینک' : 'Play URL'}
            </button>
          </form>
        </div>

        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Music className="w-4 h-4 text-indigo-400" />
            {isFa ? 'پلی‌لیست‌ها و آهنگ‌ها' : 'Playlists & Tracks'}
          </h2>

          {playlists.length === 0 ? (
            <div className="glass-card rounded-2xl p-5 text-xs text-slate-400">
              {isFa ? 'پلی‌لیستی موجود نیست.' : 'No playlists available.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {playlists.map((pl) => (
                <div key={pl.id} className="glass-card rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold text-white">{pl.name}</div>
                      <div className="text-[11px] text-slate-400">
                        {(pl.tracks || []).length} {isFa ? 'ترک' : 'tracks'}
                      </div>
                    </div>
                    <button
                      onClick={() => sendControl('play', { playlistId: pl.id, index: 0 })}
                      disabled={busy || (pl.tracks || []).length === 0}
                      className="btn-secondary text-xs px-3 py-1.5 flex items-center gap-1"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {isFa ? 'پخش لیست' : 'Play All'}
                    </button>
                  </div>

                  <div className="space-y-1.5 max-h-60 overflow-y-auto pe-1">
                    {(pl.tracks || []).map((trk: any, idx: number) => (
                      <div
                        key={trk.id}
                        className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-900/60 hover:bg-slate-800/70 transition"
                      >
                        <div className="min-w-0">
                          <div className="text-xs text-slate-100 truncate">{trk.title}</div>
                          {trk.artist && <div className="text-[10px] text-slate-400 truncate">{trk.artist}</div>}
                        </div>
                        <button
                          onClick={() => sendControl('play', { playlistId: pl.id, index: idx })}
                          disabled={busy}
                          className="p-1.5 rounded-lg bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/35 shrink-0"
                          title={isFa ? 'پخش' : 'Play'}
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {radios.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Radio className="w-4 h-4 text-emerald-400" />
              {isFa ? 'ایستگاه‌های رادیو' : 'Radio Stations'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {radios.map((r) => (
                <button
                  key={r.id}
                  onClick={() => sendControl('radio', { url: r.url, title: r.name })}
                  disabled={busy}
                  className="glass-card rounded-xl p-3 text-start hover:border-emerald-500/40 transition flex items-center justify-between"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-white truncate">{r.name}</div>
                    <div className="text-[10px] text-slate-400">{r.genre}</div>
                  </div>
                  <Play className="w-4 h-4 text-emerald-400 shrink-0" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
