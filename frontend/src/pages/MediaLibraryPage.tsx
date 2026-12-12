import React, { useEffect, useState } from 'react';
import { ListMusic, Radio, Upload, Plus, Play, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { Lang } from '../i18n/translations';

interface MediaLibraryPageProps {
  lang?: Lang;
  bots: any[];
}

export const MediaLibraryPage: React.FC<MediaLibraryPageProps> = ({ lang = 'en', bots }) => {
  const isFa = lang === 'fa';
  const musicBots = bots.filter((b) => b.type === 'music');
  const [targetBotId, setTargetBotId] = useState(musicBots[0]?.id || '');
  const [tab, setTab] = useState<'playlists' | 'radios' | 'uploads'>('playlists');

  const [playlists, setPlaylists] = useState<any[]>([]);
  const [selectedPlId, setSelectedPlId] = useState('');
  const [newPlName, setNewPlName] = useState('');
  const [trackTitle, setTrackTitle] = useState('');
  const [trackUrl, setTrackUrl] = useState('');
  const [trackType, setTrackType] = useState<'youtube' | 'radio' | 'direct' | 'local'>('youtube');

  const [radios, setRadios] = useState<any[]>([]);
  const [radName, setRadName] = useState('');
  const [radGenre, setRadGenre] = useState('');
  const [radUrl, setRadUrl] = useState('');
  const [radBitrate, setRadBitrate] = useState('192kbps');

  const [audioFiles, setAudioFiles] = useState<any[]>([]);
  const [uploading, setUploading] = useState(false);

  const loadAll = async () => {
    const [pl, rd, au] = await Promise.all([
      api('/music/playlists'),
      api('/music/radios'),
      api('/music/audio'),
    ]);
    setPlaylists(pl.playlists || []);
    setRadios(rd.radios || []);
    setAudioFiles(au.files || []);
    if (!selectedPlId && pl.playlists?.length) setSelectedPlId(pl.playlists[0].id);
  };

  useEffect(() => {
    loadAll().catch(() => {});
  }, []);

  useEffect(() => {
    if (!targetBotId && musicBots.length) setTargetBotId(musicBots[0].id);
  }, [bots]);

  const playOnBot = async (action: 'play' | 'radio', payload: any) => {
    if (!targetBotId) {
      return alert(isFa ? 'ابتدا در بخش موزیک‌بات‌ها یک بات بسازید.' : 'Create a MusicBot first.');
    }
    await api(`/music/${targetBotId}/control`, {
      method: 'POST',
      body: JSON.stringify({ action, payload }),
    });
  };

  const createPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlName.trim()) return;
    await api('/music/playlists', {
      method: 'POST',
      body: JSON.stringify({ name: newPlName }),
    });
    setNewPlName('');
    loadAll();
  };

  const addTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlId || !trackUrl) return;
    await api(`/music/playlists/${selectedPlId}/tracks`, {
      method: 'POST',
      body: JSON.stringify({ title: trackTitle || trackUrl, url: trackUrl, source_type: trackType }),
    });
    setTrackTitle('');
    setTrackUrl('');
    loadAll();
  };

  const addRadio = async (e: React.FormEvent) => {
    e.preventDefault();
    await api('/music/radios', {
      method: 'POST',
      body: JSON.stringify({ name: radName, genre: radGenre || 'Radio', url: radUrl, bitrate: radBitrate }),
    });
    setRadName('');
    setRadGenre('');
    setRadUrl('');
    loadAll();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      await api('/music/audio/upload', {
        method: 'POST',
        body: JSON.stringify({ filename: file.name, mimeType: file.type, base64 }),
      });
      loadAll();
    } finally {
      setUploading(false);
    }
  };

  const currentPl = playlists.find((p) => p.id === selectedPlId);

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setTab('playlists')}
            className={`px-4 py-2 rounded-xl text-xs font-medium flex items-center gap-2 ${
              tab === 'playlists' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30' : 'text-slate-400'
            }`}
          >
            <ListMusic className="w-4 h-4" /> {isFa ? 'پلی‌لیست‌ها' : 'Playlists'}
          </button>
          <button
            onClick={() => setTab('radios')}
            className={`px-4 py-2 rounded-xl text-xs font-medium flex items-center gap-2 ${
              tab === 'radios' ? 'bg-violet-500/20 text-violet-300 border border-violet-500/30' : 'text-slate-400'
            }`}
          >
            <Radio className="w-4 h-4" /> {isFa ? 'ایستگاه‌های رادیو' : 'Radio Stations'}
          </button>
          <button
            onClick={() => setTab('uploads')}
            className={`px-4 py-2 rounded-xl text-xs font-medium flex items-center gap-2 ${
              tab === 'uploads' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'text-slate-400'
            }`}
          >
            <Upload className="w-4 h-4" /> {isFa ? 'فایل‌های صوتی داخلی' : 'Local Audio Uploads'}
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-400">{isFa ? 'پخش روی بات:' : 'Target Bot:'}</span>
          <select
            value={targetBotId}
            onChange={(e) => setTargetBotId(e.target.value)}
            className="glass-input py-1.5"
          >
            {musicBots.length === 0 && <option value="">{isFa ? 'موزیک‌باتی موجود نیست' : 'No MusicBots'}</option>}
            {musicBots.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>
      </div>

      {tab === 'playlists' && (
        <div className="glass-card rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  onClick={() => setSelectedPlId(pl.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border ${
                    selectedPlId === pl.id
                      ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400'
                  }`}
                >
                  {pl.name} ({pl.tracks?.length || 0})
                </button>
              ))}
            </div>
            <form onSubmit={createPlaylist} className="flex gap-2">
              <input
                type="text"
                value={newPlName}
                onChange={(e) => setNewPlName(e.target.value)}
                placeholder={isFa ? 'نام پلی‌لیست جدید' : 'New playlist name'}
                className="glass-input py-1.5 text-xs"
              />
              <button type="submit" className="btn-primary py-1.5 px-3 text-xs flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> {isFa ? 'ساخت' : 'Create'}
              </button>
            </form>
          </div>

          {currentPl && (
            <>
              <form onSubmit={addTrack} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  value={trackTitle}
                  onChange={(e) => setTrackTitle(e.target.value)}
                  placeholder={isFa ? 'عنوان آهنگ' : 'Track title'}
                  className="glass-input py-2 text-xs"
                />
                {trackType === 'local' ? (
                  <select
                    value={trackUrl}
                    onChange={(e) => {
                      const f = audioFiles.find((x) => `/api/music/stream/${x.filename}` === e.target.value);
                      setTrackUrl(e.target.value);
                      if (f && !trackTitle) setTrackTitle(f.original_name);
                    }}
                    className="glass-input py-2 text-xs sm:col-span-2"
                    required
                  >
                    <option value="">{isFa ? 'انتخاب فایل صوتی آپلود شده...' : 'Select uploaded local audio...'}</option>
                    {audioFiles.map((f) => (
                      <option key={f.id} value={`/api/music/stream/${f.filename}`}>
                        {f.original_name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="url"
                    value={trackUrl}
                    onChange={(e) => setTrackUrl(e.target.value)}
                    placeholder={isFa ? 'لینک YouTube / SoundCloud / MP3' : 'YouTube / SoundCloud / MP3 URL'}
                    className="glass-input py-2 text-xs sm:col-span-2"
                    dir="ltr"
                    required
                  />
                )}
                <div className="flex gap-2">
                  <select
                    value={trackType}
                    onChange={(e) => {
                      setTrackType(e.target.value as any);
                      setTrackUrl('');
                    }}
                    className="glass-input py-2 text-xs"
                  >
                    <option value="youtube">YouTube</option>
                    <option value="radio">Radio</option>
                    <option value="direct">MP3</option>
                    <option value="local">{isFa ? 'فایل لوکال' : 'Local File'}</option>
                  </select>
                  <button type="submit" className="btn-primary py-2 px-3 text-xs"><Plus className="w-4 h-4" /></button>
                </div>
              </form>

              <div className="space-y-2">
                {(currentPl.tracks || []).map((trk: any, i: number) => (
                  <div key={trk.id} className="flex items-center justify-between p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs">
                    <div className="truncate">
                      <span className="text-slate-500 me-2">{i + 1}.</span>
                      <span className="text-white font-medium">{trk.title}</span>
                      <span className="text-slate-500 ms-2">{trk.url}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => playOnBot('play', { playlistId: currentPl.id, index: i })}
                        className="p-1.5 rounded-lg bg-cyan-500/15 text-cyan-300"
                        title={isFa ? 'پخش' : 'Play'}
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={async () => {
                          await api(`/music/playlists/${currentPl.id}/tracks/${trk.id}`, { method: 'DELETE' });
                          loadAll();
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-400"
                        title={isFa ? 'حذف' : 'Delete'}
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
      )}

      {tab === 'radios' && (
        <div className="glass-card rounded-2xl p-6 space-y-5">
          <form onSubmit={addRadio} className="grid grid-cols-1 md:grid-cols-5 gap-2">
            <input type="text" value={radName} onChange={(e) => setRadName(e.target.value)} placeholder={isFa ? 'نام ایستگاه رادیو' : 'Station name'} className="glass-input text-xs" required />
            <input type="text" value={radGenre} onChange={(e) => setRadGenre(e.target.value)} placeholder={isFa ? 'سبک (مثلاً Pop / Chill)' : 'Genre (e.g. Pop / Chill)'} className="glass-input text-xs" />
            <input type="url" value={radUrl} onChange={(e) => setRadUrl(e.target.value)} placeholder={isFa ? 'لینک استریم رادیو' : 'Stream URL'} className="glass-input text-xs md:col-span-2" dir="ltr" required />
            <div className="flex gap-2">
              <input type="text" value={radBitrate} onChange={(e) => setRadBitrate(e.target.value)} placeholder="192kbps" className="glass-input text-xs w-24" dir="ltr" />
              <button type="submit" className="btn-primary text-xs px-3"><Plus className="w-4 h-4" /></button>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {radios.map((r) => (
              <div key={r.id} className="flex items-center justify-between p-4 rounded-xl bg-slate-950/60 border border-slate-800/80">
                <div className="min-w-0">
                  <h4 className="text-sm font-semibold text-white">{r.name}</h4>
                  <p className="text-xs text-slate-400">{r.genre} • {r.bitrate} • {r.country}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => playOnBot('radio', { url: r.url, title: r.name })}
                    className="btn-primary py-1.5 px-3 text-xs flex items-center gap-1"
                  >
                    <Play className="w-3.5 h-3.5" /> {isFa ? 'پخش' : 'Play'}
                  </button>
                  <button
                    onClick={async () => {
                      await api(`/music/radios/${r.id}`, { method: 'DELETE' });
                      loadAll();
                    }}
                    className="p-2 text-slate-400 hover:text-rose-400"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'uploads' && (
        <div className="glass-card rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="font-semibold text-white">{isFa ? 'آپلود موزیک و افکت صوتی داخلی' : 'Upload Local Audio / SFX'}</h4>
              <p className="text-xs text-slate-400">
                {isFa
                  ? 'فایل‌های MP3/WAV/OGG آپلودشده مستقیماً برای بات‌های موزیک و بات ولکام قابل پخش هستند.'
                  : 'Uploaded MP3/WAV/OGG files can be played directly on MusicBots and Welcome Bots.'}
              </p>
            </div>
            <label className="btn-primary text-xs cursor-pointer flex items-center gap-2">
              <Upload className="w-4 h-4" />
              {uploading ? (isFa ? 'در حال آپلود...' : 'Uploading...') : isFa ? 'انتخاب فایل صوتی' : 'Choose Audio File'}
              <input type="file" accept="audio/*" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>

          <div className="space-y-2">
            {audioFiles.map((f) => {
              const streamUrl = `${window.location.origin}/api/music/stream/${f.filename}`;
              return (
                <div key={f.id} className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs">
                  <div className="min-w-0">
                    <p className="text-white font-medium truncate">{f.original_name}</p>
                    <p className="text-slate-500">{(f.size_bytes / 1024 / 1024).toFixed(2)} MB</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => playOnBot('radio', { url: streamUrl, title: f.original_name })}
                      className="btn-primary py-1.5 px-3 text-xs flex items-center gap-1"
                    >
                      <Play className="w-3.5 h-3.5" /> {isFa ? 'پخش' : 'Play'}
                    </button>
                    <button
                      onClick={async () => {
                        await api(`/music/audio/${f.id}`, { method: 'DELETE' });
                        loadAll();
                      }}
                      className="p-2 text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
