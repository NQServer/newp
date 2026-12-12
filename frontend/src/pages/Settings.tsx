import React, { useEffect, useState } from 'react';
import { Server, Key, CheckCircle2, XCircle, Plus, Trash2, Copy, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { Lang, translations } from '../i18n/translations';

interface SettingsProps {
  lang: Lang;
  onRefresh: () => void;
}

export const Settings: React.FC<SettingsProps> = ({ lang, onRefresh }) => {
  const t = translations[lang];
  const [profile, setProfile] = useState<any>({
    name: 'Primary TeaSpeak Server',
    mode: 'hybrid',
    host: '',
    voicePort: 9987,
    sid: 1,
    queryPort: 10101,
    queryUser: 'serveradmin',
    queryPass: '',
    botNickname: 'Jacob',
    privilegeToken: '',
    webQueryUrl: '',
    apiKey: '',
    allowSelfSigned: true,
  });

  const [testResult, setTestResult] = useState<any>(null);
  const [tokenMsg, setTokenMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [panelKeys, setPanelKeys] = useState<any[]>([]);
  const [newKeyName, setNewKeyName] = useState('');
  const [createdRawKey, setCreatedRawKey] = useState('');
  const [teaCreatedKey, setTeaCreatedKey] = useState('');

  useEffect(() => {
    api('/settings/server-profile').then((res) => {
      if (res.profile) setProfile(res.profile);
    });
    api('/settings/panel-apikeys').then((res) => setPanelKeys(res.keys || []));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api('/settings/server-profile', {
        method: 'PUT',
        body: JSON.stringify(profile),
      });
      onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTestResult(null);
    const res = await api('/settings/test-connection', {
      method: 'POST',
      body: JSON.stringify(profile),
    });
    setTestResult(res);
  };

  const handleApplyToken = async () => {
    setTokenMsg('');
    if (!profile.privilegeToken || String(profile.privilegeToken).includes('••••')) {
      setTokenMsg('ابتدا توکن جدید سرور گروپ را در کادر بالا وارد کنید.');
      return;
    }
    try {
      const res = await api('/settings/use-token', {
        method: 'POST',
        body: JSON.stringify({ token: profile.privilegeToken }),
      });
      setTokenMsg(res.ok ? 'توکن با موفقیت روی سرور اعمال شد!' : `خطا: ${res.message}`);
    } catch (err: any) {
      setTokenMsg(`خطا: ${err.message}`);
    }
  };

  const generateTeaSpeakApiKey = async () => {
    const res = await api('/settings/teaspeak-apikeys', {
      method: 'POST',
      body: JSON.stringify({ scope: 'manage', lifetime: 0 }),
    });
    if (res.data?.[0]?.apikey) {
      setTeaCreatedKey(res.data[0].apikey);
    }
  };

  const generatePanelKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await api('/settings/panel-apikeys', {
      method: 'POST',
      body: JSON.stringify({ name: newKeyName || 'External Bot', scope: 'manage' }),
    });
    setCreatedRawKey(res.apiKey);
    setNewKeyName('');
    const list = await api('/settings/panel-apikeys');
    setPanelKeys(list.keys || []);
  };

  const deletePanelKey = async (id: string) => {
    await api(`/settings/panel-apikeys/${id}`, { method: 'DELETE' });
    setPanelKeys(panelKeys.filter((k) => k.id !== id));
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <form onSubmit={handleSave} className="glass-card rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-white flex items-center gap-2">
            <Server className="w-5 h-5 text-cyan-400" />
            {t.settings.title}
          </h3>
          <span className="text-xs px-2.5 py-1 rounded-full bg-cyan-500/15 text-cyan-300">
            Bot: {profile.botNickname || 'Jacob'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1">حالت اتصال</label>
            <select
              value={profile.mode}
              onChange={(e) => setProfile({ ...profile, mode: e.target.value })}
              className="glass-input w-full"
            >
              <option value="hybrid">Hybrid (ServerQuery + API Key)</option>
              <option value="webquery">WebQuery API Key (x-api-key)</option>
              <option value="serverquery">TeaSpeak Raw ServerQuery</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">آی‌پی یا دامنه سرور (بدون پورت)</label>
            <input
              type="text"
              value={profile.host}
              onChange={(e) => setProfile({ ...profile, host: e.target.value })}
              placeholder="92.114.50.45"
              className="glass-input w-full"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">پورت ویس سرور (مثلاً 9988)</label>
            <input
              type="number"
              value={profile.voicePort ?? 9987}
              onChange={(e) => setProfile({ ...profile, voicePort: Number(e.target.value) })}
              className="glass-input w-full"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">نام نمایشی بات (Nickname)</label>
            <input
              type="text"
              value={profile.botNickname ?? 'Jacob'}
              onChange={(e) => setProfile({ ...profile, botNickname: e.target.value })}
              placeholder="Jacob"
              className="glass-input w-full"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1">پورت ServerQuery (پیش‌فرض: 10101)</label>
            <input
              type="number"
              value={profile.queryPort}
              onChange={(e) => setProfile({ ...profile, queryPort: Number(e.target.value) })}
              className="glass-input w-full"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Virtual Server ID (SID)</label>
            <input
              type="number"
              value={profile.sid}
              onChange={(e) => setProfile({ ...profile, sid: Number(e.target.value) })}
              className="glass-input w-full"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">نام کاربری Query</label>
            <input
              type="text"
              value={profile.queryUser}
              onChange={(e) => setProfile({ ...profile, queryUser: e.target.value })}
              className="glass-input w-full"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">رمز عبور Query</label>
            <input
              type="password"
              value={profile.queryPass}
              onChange={(e) => setProfile({ ...profile, queryPass: e.target.value })}
              className="glass-input w-full"
            />
          </div>
        </div>

        {/* Privilege Key / Server Group Token */}
        <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-2">
          <label className="block text-xs font-medium text-amber-300 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" />
            توکن سرور گروپ / Privilege Key (برای رنک دادن به بات جهت ویرایش تایم و کانال‌ها)
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={profile.privilegeToken || ''}
              onChange={(e) => setProfile({ ...profile, privilegeToken: e.target.value })}
              placeholder="توکن سرور گروپ یا Privilege Key را وارد کنید..."
              className="glass-input flex-1 min-w-[220px]"
            />
            <button type="button" onClick={handleApplyToken} className="btn-secondary text-xs">
              اعمال توکن (Use Token)
            </button>
          </div>
          {tokenMsg && <p className="text-xs text-cyan-300">{tokenMsg}</p>}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-800/80">
          <div>
            <label className="block text-xs text-slate-400 mb-1">آدرس WebQuery (مثال: http://host:10080)</label>
            <input
              type="text"
              value={profile.webQueryUrl}
              onChange={(e) => setProfile({ ...profile, webQueryUrl: e.target.value })}
              placeholder="http://92.114.50.45:10080"
              className="glass-input w-full"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">کلید API سرور (x-api-key)</label>
            <input
              type="password"
              value={profile.apiKey}
              onChange={(e) => setProfile({ ...profile, apiKey: e.target.value })}
              placeholder="کلید WebQuery سرور"
              className="glass-input w-full"
            />
          </div>
        </div>

        {testResult && (
          <div
            className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 ${
              testResult.serverQueryOk || testResult.webQueryOk
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
            }`}
          >
            {testResult.serverQueryOk || testResult.webQueryOk ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0" />
            )}
            <span>
              ServerQuery: {testResult.serverQueryOk ? 'OK' : 'Fail'} | WebQuery API Key:{' '}
              {testResult.webQueryOk ? 'OK' : 'Fail'}
              {testResult.serverName ? ` — ${testResult.serverName}` : ''}
              {testResult.error ? ` (${testResult.error})` : ''}
            </span>
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={saving} className="btn-primary text-sm">
            {saving ? 'در حال ذخیره...' : t.settings.save}
          </button>
          <button type="button" onClick={handleTest} className="btn-secondary text-sm">
            {t.settings.testConn}
          </button>
          <button
            type="button"
            onClick={generateTeaSpeakApiKey}
            className="btn-secondary text-sm flex items-center gap-1.5"
          >
            <Key className="w-4 h-4 text-amber-400" />
            ساخت API Key روی سرور (apikeyadd)
          </button>
        </div>

        {teaCreatedKey && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center justify-between">
            <span>TeaSpeak API Key: <code className="font-mono">{teaCreatedKey}</code></span>
            <button type="button" onClick={() => navigator.clipboard.writeText(teaCreatedKey)}>
              <Copy className="w-4 h-4" />
            </button>
          </div>
        )}
      </form>

      {/* Panel API Keys */}
      <div className="glass-card rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold text-white flex items-center gap-2">
            <Key className="w-5 h-5 text-violet-400" />
            {t.settings.panelApiKeys}
          </h3>
          <form onSubmit={generatePanelKey} className="flex gap-2">
            <input
              type="text"
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="نام کلید (مثال: Discord Bot)"
              className="glass-input py-1.5 text-xs"
            />
            <button type="submit" className="btn-primary py-1.5 px-3 text-xs flex items-center gap-1">
              <Plus className="w-3.5 h-3.5" />
              {t.settings.generateKey}
            </button>
          </form>
        </div>

        {createdRawKey && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between">
            <span>کلید جدید پنل (فقط یکبار نمایش داده می‌شود): <code className="font-mono">{createdRawKey}</code></span>
            <button onClick={() => navigator.clipboard.writeText(createdRawKey)}>
              <Copy className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="space-y-2">
          {panelKeys.map((k) => (
            <div
              key={k.id}
              className="flex items-center justify-between p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs"
            >
              <div>
                <span className="font-medium text-white">{k.name}</span>
                <span className="ms-3 font-mono text-slate-400">{k.key_prefix}••••</span>
              </div>
              <button onClick={() => deletePanelKey(k.id)} className="text-slate-400 hover:text-rose-400">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
