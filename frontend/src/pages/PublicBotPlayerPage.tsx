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
  AudioWaveform,
  Save,
} from 'lucide-react';
import { Lang } from '../i18n/translations';

interface PublicBotPlayerPageProps {
  slug: string;
  lang?: Lang;
  setLang?: (l: Lang) => void;
}

const EQ_PRESET_VALUES: Record<string, [number, number, number, number, number]> = {
  flat: [0, 0, 0, 0, 0],
  bass_boost: [7, 4, 0, -1, 1],
  vocal: [-2, 0, 4, 5, 2],
  pop: [-1, 2, 4, 2, -1],
  rock: [5, 2, -1, 3, 5],
  electronic: [6, 3, -1, 2, 5],
  treble_boost: [0, 0, 1, 4, 7],
  soft: [2, 1, 0, -2, -3],
};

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
  const [showEq, setShowEq] = useState(false);
  const [eqCfg, setEqCfg] = useState<any>({
    audioQuality: 'high',
    eqPreset: 'flat',
    eqBass: 0,
    eqLowMid: 0,
    eqMid: 0,
    eqHighMid: 0,
    eqTreble: 0,
    loudnorm: true,
  });
  const [eqDirty, setEqDirty] = useState(false);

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
        if (json.audioConfig && !eqDirty) {
          setEqCfg(json.audioConfig);
        }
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
    const isVol = action === 'volume';
    if (!isVol) setBusy(true);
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
      if (!isVol) {
        await loadState(token);
      }
    } catch {
      setActionError(isFa ? 'خطا در ارتباط با سرور.' : 'Server connection error.');
    } finally {
      if (!isVol) setBusy(false);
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
                max={data.audioConfig?.maxVolume ?? 100}
                value={st.volume ?? 50}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setData((prev: any) => prev ? { ...prev, state: { ...prev.state, volume: v } } : prev);
                  sendControl('volume', { volume: v });
                }}
                className="w-28 accent-indigo-500"
              />
              <span className="text-xs text-slate-300 w-8 text-end">{st.volume ?? 50}%</span>
              <button
                type="button"
                onClick={() => setShowEq((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border flex items-center gap-1 transition ${
                  showEq
                    ? 'bg-indigo-500/25 border-indigo-400/50 text-indigo-200'
                    : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                <AudioWaveform className="w-3.5 h-3.5" />
                {isFa ? 'اکولایزر' : 'EQ'}
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!customUrl.trim()) return;
              sendControl('play', { url: customUrl.trim() });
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

        {showEq && (
          <div className="glass-card rounded-2xl p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 font-semibold text-indigo-300">
                <AudioWaveform className="w-4 h-4" />
                {isFa ? 'اکولایزر و کیفیت صدای این بات' : 'Bot Equalizer & Audio Quality'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEqDirty(true);
                    setEqCfg({
                      ...eqCfg,
                      eqPreset: 'flat',
                      eqBass: 0,
                      eqLowMid: 0,
                      eqMid: 0,
                      eqHighMid: 0,
                      eqTreble: 0,
                    });
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                >
                  {isFa ? 'ریست' : 'Reset'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    await sendControl('audio', eqCfg);
                    setEqDirty(false);
                  }}
                  className="btn-primary px-3 py-1.5 flex items-center gap-1"
                >
                  <Save className="w-3.5 h-3.5" />
                  {isFa ? 'اعمال صدا و اکولایزر' : 'Apply Audio & EQ'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">{isFa ? 'کیفیت Opus' : 'Audio Quality'}</label>
                <select
                  value={eqCfg.audioQuality || 'high'}
                  onChange={(e) => {
                    setEqDirty(true);
                    setEqCfg({ ...eqCfg, audioQuality: e.target.value });
                  }}
                  className="glass-input w-full"
                >
                  <option value="low">Low (64 kbps)</option>
                  <option value="medium">Medium (96 kbps)</option>
                  <option value="high">High (128 kbps)</option>
                  <option value="studio">Studio Opus (192 kbps)</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">{isFa ? 'پریست اکولایزر' : 'EQ Preset'}</label>
                <select
                  value={eqCfg.eqPreset || 'flat'}
                  onChange={(e) => {
                    const preset = e.target.value;
                    const vals = EQ_PRESET_VALUES[preset] || [0, 0, 0, 0, 0];
                    setEqDirty(true);
                    setEqCfg({
                      ...eqCfg,
                      eqPreset: preset,
                      eqBass: vals[0],
                      eqLowMid: vals[1],
                      eqMid: vals[2],
                      eqHighMid: vals[3],
                      eqTreble: vals[4],
                    });
                  }}
                  className="glass-input w-full"
                >
                  <option value="flat">{isFa ? 'عادی (Flat)' : 'Flat (Default)'}</option>
                  <option value="bass_boost">{isFa ? 'تقویت بیس (Bass Boost)' : 'Bass Boost'}</option>
                  <option value="vocal">{isFa ? 'تمرکز روی صدا (Vocal)' : 'Vocal Clarity'}</option>
                  <option value="pop">{isFa ? 'پاپ (Pop)' : 'Pop'}</option>
                  <option value="rock">{isFa ? 'راک (Rock)' : 'Rock'}</option>
                  <option value="electronic">{isFa ? 'الکترونیک (EDM)' : 'Electronic / EDM'}</option>
                  <option value="treble_boost">{isFa ? 'شفافیت بالا (Treble)' : 'Treble Boost'}</option>
                  <option value="soft">{isFa ? 'ملایم (Soft)' : 'Soft / Warm'}</option>
                  <option value="custom">{isFa ? 'دستی (Custom)' : 'Custom'}</option>
                </select>
              </div>

              <label className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 cursor-pointer self-end">
                <span className="text-slate-300">{isFa ? 'نرمال‌سازی صدا (Loudnorm)' : 'Loudnorm'}</span>
                <input
                  type="checkbox"
                  checked={eqCfg.loudnorm ?? true}
                  onChange={(e) => {
                    setEqDirty(true);
                    setEqCfg({ ...eqCfg, loudnorm: e.target.checked });
                  }}
                  className="w-4 h-4 accent-indigo-400"
                />
              </label>
            </div>

            <div className="grid grid-cols-5 gap-2 text-center">
              {[
                { key: 'eqBass', label: '60Hz', sub: isFa ? 'بیس' : 'Bass' },
                { key: 'eqLowMid', label: '230Hz', sub: isFa ? 'لو-مید' : 'Low-Mid' },
                { key: 'eqMid', label: '910Hz', sub: isFa ? 'مید' : 'Mid' },
                { key: 'eqHighMid', label: '3.6kHz', sub: isFa ? 'های-مید' : 'High-Mid' },
                { key: 'eqTreble', label: '14kHz', sub: isFa ? 'تریبل' : 'Treble' },
              ].map((band) => {
                const val = Number(eqCfg[band.key] ?? 0);
                return (
                  <div key={band.key} className="p-2 rounded-xl bg-slate-900/70 border border-slate-800/80 space-y-1.5">
                    <div className="font-semibold text-white">{band.label}</div>
                    <div className="text-[10px] text-slate-400">{band.sub}</div>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={1}
                      value={val}
                      onChange={(e) => {
                        setEqDirty(true);
                        setEqCfg({
                          ...eqCfg,
                          eqPreset: 'custom',
                          [band.key]: Number(e.target.value),
                        });
                      }}
                      className="w-full accent-indigo-400"
                    />
                    <div className="font-mono text-indigo-300">
                      {val > 0 ? `+${val}dB` : `${val}dB`}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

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
