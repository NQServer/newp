import React, { useState } from 'react';
import { Radio, Lock, User, AlertCircle, Languages } from 'lucide-react';
import { api, setToken } from '../lib/api';
import { Lang } from '../i18n/translations';

interface LoginProps {
  lang?: Lang;
  setLang?: (l: Lang) => void;
  onSuccess: () => void;
}

export const Login: React.FC<LoginProps> = ({ lang = 'en', setLang, onSuccess }) => {
  const isFa = lang === 'fa';
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setToken(res.token);
      onSuccess();
    } catch (err: any) {
      setError(err.message || (isFa ? 'ورود ناموفق بود' : 'Login failed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-cyan-950/30 via-[#070b14] to-[#050811]">
      <div className="w-full max-w-md glass-card rounded-3xl p-8 space-y-6 relative">
        {setLang && (
          <button
            type="button"
            onClick={() => setLang(isFa ? 'en' : 'fa')}
            className="absolute top-5 end-5 px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-xs text-slate-300 flex items-center gap-1.5"
          >
            <Languages className="w-3.5 h-3.5" />
            {isFa ? 'EN' : 'FA'}
          </button>
        )}

        <div className="text-center space-y-2">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-cyan-500 to-violet-600 flex items-center justify-center shadow-xl shadow-cyan-500/25">
            <Radio className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-2xl font-bold text-white">Jacob Panel</h1>
          <p className="text-sm text-slate-400">
            {isFa ? 'پنل مدیریت اختصاصی سرور و بات‌های TeaSpeak' : 'TeaSpeak & TeamSpeak Bot Management Panel'}
          </p>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              {isFa ? 'نام کاربری' : 'Username'}
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-500 absolute top-3 start-3.5" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="glass-input w-full ps-10"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              {isFa ? 'رمز عبور' : 'Password'}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute top-3 start-3.5" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="glass-input w-full ps-10"
                required
              />
            </div>
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full py-3">
            {loading ? (isFa ? 'در حال ورود...' : 'Signing in...') : isFa ? 'ورود به پنل' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
};
