import React, { useEffect, useState } from 'react';
import {
  Music,
  Play,
  Pause,
  Square,
  SkipForward,
  SkipBack,
  Volume2,
  Plus,
  Trash2,
  Radio,
  Disc3,
  Sparkles,
} from 'lucide-react';
import { api } from '../lib/api';
import { Lang, translations } from '../i18n/translations';

interface MusicStudioProps {
  lang: Lang;
  bots: any[];
  channels: any[];
  onRefresh: () => void;
}

export const MusicStudio: React.FC<MusicStudioProps> = ({ lang, bots, channels, onRefresh }) => {
  const t = translations[lang];
  const musicBots = bots.filter((b) => b.type === 'music');
  const [selectedBotId, setSelectedBotId] = useState(musicBots[0]?.id || '');
  const [playlists, setPlaylists] = useState<any[]>([]);
  const [states, setStates] = useState<any[]>([]);

  const [newPlName, setNewPlName] = useState('');
  const [selectedPlId, setSelectedPlId] = useState('');
  const [trackTitle, setTrackTitle] = useState('');
  const [trackUrl, setTrackUrl] = useState('');
  const [trackType, setTrackType] = useState<'youtube' | 'radio' | 'direct'>('youtube');

  const loadMusicData = async () => {
    const [plRes, stRes] = await Promise.all([api('/music/playlists'), api('/music/states')]);
    setPlaylists(plRes.playlists || []);
    setStates(stRes.states || []);
    if (!selectedPlId && plRes.playlists?.length) {
      setSelectedPlId(plRes.playlists[0].id);
    }
  };

  useEffect(() => {
    loadMusicData().catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedBotId && musicBots.length) {
      setSelectedBotId(musicBots[0].id);
    }
  }, [bots]);

  const activeBot = musicBots.find((b) => b.id === selectedBotId);
  const activeState = states.find((s) => s.botId === selectedBotId) || {
    volume: activeBot?.config?.volume ?? 50,
    mode: activeBot?.config?.mode || 'voice',
    isPlaying: false,
    isPaused: false,
    currentTrack: null,
  };

  const sendControl = async (action: string, payload?: any) => {
    if (!selectedBotId) return;
    await api(`/music/${selectedBotId}/control`, {
      method: 'POST',
      body: JSON.stringify({ action, payload }),
    });
    await loadMusicData();
  };

  const spawnNativeTeaBot = async () => {
    const cid = activeBot?.config?.channelId || channels[0]?.cid || '1';
    await api('/music/teaspeak-bot', {
      method: 'POST',
      body: JSON.stringify({ channelId: cid }),
    });
    onRefresh();
  };

  const createPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlName.trim()) return;
    await api('/music/playlists', {
      method: 'POST',
      body: JSON.stringify({ name: newPlName, loop: true, shuffle: false }),
    });
    setNewPlName('');
    loadMusicData();
  };

  const addTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlId || !trackUrl.trim()) return;
    await api(`/music/playlists/${selectedPlId}/tracks`, {
      method: 'POST',
      body: JSON.stringify({ title: trackTitle || trackUrl, url: trackUrl, source_type: trackType }),
    });
    setTrackTitle('');
    setTrackUrl('');
    loadMusicData();
  };

  const deleteTrack = async (plId: string, trackId: string) => {
    await api(`/music/playlists/${plId}/tracks/${trackId}`, { method: 'DELETE' });
    loadMusicData();
  };

  const updateAutoDjConfig = async (patch: Record<string, any>) => {
    if (!activeBot) return;
    await api(`/bots/${activeBot.id}`, {
      method: 'PUT',
      body: JSON.stringify({ config: { ...activeBot.config, ...patch } }),
    });
    onRefresh();
  };

  const currentPlaylist = playlists.find((p) => p.id === selectedPlId);

  return (
    <div className="space-y-6">
      {/* Top Bar: Bot Selector & Native TeaSpeak MusicBot Spawner */}
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-violet-500/20 text-violet-300 flex items-center justify-center">
            <Disc3 className={`w-6 h-6 ${activeState.isPlaying ? 'animate-spin' : ''}`} />
          </div>
          <div>
            <h3 className="font-semibold text-white">{t.music.title}</h3>
            <p className="text-xs text-slate-400">
              {activeState.currentTrack
                ? `Now Playing: ${activeState.currentTrack.title}`
                : 'آماده پخش در سرور TeaSpeak'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={selectedBotId}
            onChange={(e) => setSelectedBotId(e.target.value)}
            className="glass-input py-2 text-sm"
          >
            {musicBots.length === 0 && <option value="">موزیک‌باتی ساخته نشده</option>}
            {musicBots.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>

          <button onClick={spawnNativeTeaBot} className="btn-secondary text-xs flex items-center gap-1.5">
            <Radio className="w-4 h-4 text-cyan-400" />
            {t.music.createTeaBot}
          </button>
        </div>
      </div>

      {/* Player Controls + Auto-DJ Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="glass-card rounded-2xl p-6 space-y-5">
          <h4 className="font-semibold text-white flex items-center gap-2">
            <Music className="w-4 h-4 text-cyan-400" />
            کنترل پخش (.mbot)
          </h4>

          <div className="flex items-center justify-center gap-3 py-2">
            <button onClick={() => sendControl('prev')} className="btn-secondary p-3 rounded-full">
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              onClick={() => sendControl(activeState.isPlaying || activeState.isPaused ? 'pause' : 'autodj')}
              className="btn-primary p-4 rounded-full"
            >
              {activeState.isPlaying && !activeState.isPaused ? (
                <Pause className="w-5 h-5" />
              ) : (
                <Play className="w-5 h-5" />
              )}
            </button>
            <button onClick={() => sendControl('stop')} className="btn-secondary p-3 rounded-full">
              <Square className="w-4 h-4" />
            </button>
            <button onClick={() => sendControl('next')} className="btn-secondary p-3 rounded-full">
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs text-slate-400">
              <span className="flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5" />
                {t.music.volume}
              </span>
              <span>{activeState.volume}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={activeState.volume}
              onChange={(e) => sendControl('volume', { volume: Number(e.target.value) })}
              className="w-full accent-cyan-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2">
            <button
              onClick={() => sendControl('mode', { mode: 'voice' })}
              className={`py-2 rounded-xl text-xs font-medium border transition ${
                activeState.mode === 'voice'
                  ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400'
              }`}
            >
              {t.music.modeVoice}
            </button>
            <button
              onClick={() => sendControl('mode', { mode: 'whisper' })}
              className={`py-2 rounded-xl text-xs font-medium border transition ${
                activeState.mode === 'whisper'
                  ? 'bg-violet-500/20 border-violet-500/40 text-violet-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400'
              }`}
            >
              {t.music.modeWhisper}
            </button>
          </div>

          {activeBot && (
            <div className="pt-4 border-t border-slate-800/80 space-y-3">
              <h5 className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                {t.music.autoDjSettings}
              </h5>
              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>فعال‌سازی Auto-DJ خودکار</span>
                <input
                  type="checkbox"
                  checked={Boolean(activeBot.config?.autoDjEnabled)}
                  onChange={(e) => updateAutoDjConfig({ autoDjEnabled: e.target.checked })}
                />
              </label>
              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>توقف خودکار در کانال خالی</span>
                <input
                  type="checkbox"
                  checked={Boolean(activeBot.config?.autoPauseWhenEmpty)}
                  onChange={(e) => updateAutoDjConfig({ autoPauseWhenEmpty: e.target.checked })}
                />
              </label>
              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>دستورات چت (!play, !skip, !vol)</span>
                <input
                  type="checkbox"
                  checked={Boolean(activeBot.config?.chatCommandsEnabled)}
                  onChange={(e) => updateAutoDjConfig({ chatCommandsEnabled: e.target.checked })}
                />
              </label>
            </div>
          )}
        </div>

        {/* Playlists & Track Manager */}
        <div className="lg:col-span-2 glass-card rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h4 className="font-semibold text-white">{t.music.playlists}</h4>
            <form onSubmit={createPlaylist} className="flex gap-2">
              <input
                type="text"
                value={newPlName}
                onChange={(e) => setNewPlName(e.target.value)}
                placeholder={t.music.newPlaylist}
                className="glass-input py-1.5 text-xs"
              />
              <button type="submit" className="btn-primary py-1.5 px-3 text-xs flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" />
                ساخت
              </button>
            </form>
          </div>

          <div className="flex flex-wrap gap-2">
            {playlists.map((pl) => (
              <button
                key={pl.id}
                onClick={() => setSelectedPlId(pl.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border transition ${
                  selectedPlId === pl.id
                    ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {pl.name} ({pl.tracks?.length || 0})
              </button>
            ))}
          </div>

          {currentPlaylist && (
            <>
              <form onSubmit={addTrack} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  value={trackTitle}
                  onChange={(e) => setTrackTitle(e.target.value)}
                  placeholder="نام آهنگ / رادیو"
                  className="glass-input py-2 text-xs"
                />
                <input
                  type="url"
                  value={trackUrl}
                  onChange={(e) => setTrackUrl(e.target.value)}
                  placeholder="لینک YouTube یا استریم MP3"
                  className="glass-input py-2 text-xs sm:col-span-2"
                  required
                />
                <div className="flex gap-2">
                  <select
                    value={trackType}
                    onChange={(e) => setTrackType(e.target.value as any)}
                    className="glass-input py-2 text-xs"
                  >
                    <option value="youtube">YouTube</option>
                    <option value="radio">Radio</option>
                    <option value="direct">MP3</option>
                  </select>
                  <button type="submit" className="btn-primary py-2 px-3 text-xs">
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </form>

              <div className="space-y-2 max-h-72 overflow-y-auto">
                {(currentPlaylist.tracks || []).map((trk: any, idx: number) => (
                  <div
                    key={trk.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-slate-950/60 border border-slate-800/80"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xs text-slate-500 w-5">{idx + 1}.</span>
                      <div className="min-w-0">
                        <p className="text-sm text-white truncate">{trk.title}</p>
                        <p className="text-[11px] text-slate-500 truncate">{trk.url}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => sendControl('play', { playlistId: currentPlaylist.id, trackId: trk.id })}
                        className="p-1.5 rounded-lg bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25"
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => deleteTrack(currentPlaylist.id, trk.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
