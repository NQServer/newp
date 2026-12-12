import React from 'react';
import { Hash, User, Zap, UserX } from 'lucide-react';
import { api } from '../lib/api';
import { Lang } from '../i18n/translations';

interface ServerTreeProps {
  lang?: Lang;
  channels: any[];
  clients: any[];
  onRefresh: () => void;
}

export const ServerTree: React.FC<ServerTreeProps> = ({ lang = 'en', channels, clients, onRefresh }) => {
  const isFa = lang === 'fa';

  const handlePoke = async (clid: string) => {
    const msg = window.prompt(isFa ? 'متن پیام Poke:' : 'Poke message:');
    if (!msg) return;
    await api(`/server/clients/${clid}/poke`, {
      method: 'POST',
      body: JSON.stringify({ msg }),
    });
  };

  const handleKick = async (clid: string) => {
    if (!window.confirm(isFa ? 'کاربر از سرور کیک شود؟' : 'Kick this user from server?')) return;
    await api(`/server/clients/${clid}/kick`, {
      method: 'POST',
      body: JSON.stringify({ reasonid: 5, reasonmsg: 'Kicked via Jacob Panel' }),
    });
    onRefresh();
  };

  return (
    <div className="glass-card rounded-2xl p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-white">
          {isFa ? 'درخت چنل‌ها و کاربران آنلاین TeaSpeak' : 'Server Channels & Online Clients'}
        </h3>
        <span className="text-xs text-slate-400">
          {channels.length} {isFa ? 'چنل' : 'Channels'} | {clients.length} {isFa ? 'کلاینت' : 'Clients'}
        </span>
      </div>

      {channels.length === 0 ? (
        <p className="text-sm text-slate-400 text-center py-8">
          {isFa
            ? 'چنلی یافت نشد. ابتدا اتصال به سرور را در بخش تنظیمات برقرار کنید.'
            : 'No channels found. Connect to your TeaSpeak server in Settings first.'}
        </p>
      ) : (
        <div className="space-y-2">
          {channels.map((ch) => {
            const chClients = clients.filter((c) => String(c.cid) === String(ch.cid));
            return (
              <div key={ch.cid} className="rounded-xl bg-slate-950/60 border border-slate-800/80 p-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-medium text-cyan-200">
                    <Hash className="w-4 h-4 text-cyan-400" />
                    <span>{ch.channel_name}</span>
                    <span className="text-[11px] text-slate-500">(#{ch.cid})</span>
                  </div>
                  <span className="text-xs text-slate-400">
                    {chClients.length} {isFa ? 'کاربر' : 'users'}
                  </span>
                </div>

                {chClients.length > 0 && (
                  <div className="mt-2.5 ps-6 space-y-1.5">
                    {chClients.map((c) => (
                      <div
                        key={c.clid}
                        className="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-slate-900/70 text-xs"
                      >
                        <div className="flex items-center gap-2 text-slate-200">
                          <User className="w-3.5 h-3.5 text-emerald-400" />
                          <span>{c.client_nickname}</span>
                          {c.client_type === '1' && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px]">
                              Query
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => handlePoke(c.clid)}
                            className="p-1 rounded hover:bg-cyan-500/20 text-cyan-300"
                            title="Poke"
                          >
                            <Zap className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleKick(c.clid)}
                            className="p-1 rounded hover:bg-rose-500/20 text-rose-300"
                            title="Kick"
                          >
                            <UserX className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
