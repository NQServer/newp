import React, { useEffect, useState } from 'react';
import { Clock, Users, Save, Sparkles } from 'lucide-react';
import { api } from '../lib/api';

interface Props {
  bots: any[];
  channels: any[];
  onRefresh: () => void;
}

export const ClockCountConfig: React.FC<Props> = ({ bots, channels, onRefresh }) => {
  const clockBots = bots.filter((b) => b.type === 'clock');
  const countBots = bots.filter((b) => b.type === 'count');

  const [selectedClockId, setSelectedClockId] = useState(clockBots[0]?.id || '');
  const [clockCfg, setClockCfg] = useState<any>(
    clockBots[0]?.config || {
      channelId: '',
      template: '🕒 {time} | 📅 {shamsi}',
      timezone: 'Asia/Tehran',
      calendar: 'jalali',
      use24Hour: true,
      persianDigits: true,
      intervalSec: 15,
    }
  );
  const [clockPreview, setClockPreview] = useState('');

  const [selectedCountId, setSelectedCountId] = useState(countBots[0]?.id || '');
  const [countCfg, setCountCfg] = useState<any>(
    countBots[0]?.config || {
      channelId: '',
      template: '👥 آنلاین: {online}/{max} | استاف: {staff}',
      excludeQueries: true,
      excludeMusicBots: true,
      staffGroupIds: [],
      intervalSec: 15,
    }
  );

  useEffect(() => {
    const b = clockBots.find((x) => x.id === selectedClockId);
    if (b) setClockCfg(b.config);
  }, [selectedClockId]);

  useEffect(() => {
    const b = countBots.find((x) => x.id === selectedCountId);
    if (b) setCountCfg(b.config);
  }, [selectedCountId]);

  useEffect(() => {
    api('/bots/clock-preview', {
      method: 'POST',
      body: JSON.stringify(clockCfg),
    })
      .then((res) => setClockPreview(res.preview))
      .catch(() => {});
  }, [clockCfg]);

  const saveBot = async (id: string, cfg: any) => {
    if (!id) return;
    await api(`/bots/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ config: cfg }),
    });
    onRefresh();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Clock Bot Configurator */}
      <div className="glass-card rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-white flex items-center gap-2">
            <Clock className="w-5 h-5 text-amber-400" />
            تنظیمات بات ساعت و تاریخ روی کانال
          </h3>
          {clockBots.length > 0 && (
            <select
              value={selectedClockId}
              onChange={(e) => setSelectedClockId(e.target.value)}
              className="glass-input py-1.5 text-xs"
            >
              {clockBots.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          )}
        </div>

        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-between">
          <span className="text-xs text-amber-200 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4" />
            پیش‌نمایش زنده نام کانال:
          </span>
          <span className="font-semibold text-white text-sm" dir="auto">
            {clockPreview || '🕒 --:--'}
          </span>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">کانال هدف</label>
            <select
              value={clockCfg.channelId || ''}
              onChange={(e) => setClockCfg({ ...clockCfg, channelId: e.target.value })}
              className="glass-input w-full"
            >
              <option value="">انتخاب کانال...</option>
              {channels.map((c) => (
                <option key={c.cid} value={c.cid}>#{c.cid} — {c.channel_name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              الگوی نام کانال (متغیرها: {'{time}'}, {'{shamsi}'}, {'{gregorian}'}, {'{weekday}'}, {'{online}'})
            </label>
            <input
              type="text"
              value={clockCfg.template || ''}
              onChange={(e) => setClockCfg({ ...clockCfg, template: e.target.value })}
              className="glass-input w-full"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">منطقه زمانی</label>
              <select
                value={clockCfg.timezone || 'Asia/Tehran'}
                onChange={(e) => setClockCfg({ ...clockCfg, timezone: e.target.value })}
                className="glass-input w-full"
              >
                <option value="Asia/Tehran">Asia/Tehran (ایران)</option>
                <option value="Europe/Berlin">Europe/Berlin</option>
                <option value="Europe/London">Europe/London</option>
                <option value="UTC">UTC</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">تقویم</label>
              <select
                value={clockCfg.calendar || 'jalali'}
                onChange={(e) => setClockCfg({ ...clockCfg, calendar: e.target.value })}
                className="glass-input w-full"
              >
                <option value="jalali">شمسی (Jalali)</option>
                <option value="gregorian">میلادی (Gregorian)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-300">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={clockCfg.use24Hour ?? true}
                onChange={(e) => setClockCfg({ ...clockCfg, use24Hour: e.target.checked })}
              />
              ساعت ۲۴ ساعته
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={clockCfg.persianDigits ?? true}
                onChange={(e) => setClockCfg({ ...clockCfg, persianDigits: e.target.checked })}
              />
              اعداد فارسی (۱۲۳)
            </label>
          </div>
        </div>

        <button
          disabled={!selectedClockId}
          onClick={() => saveBot(selectedClockId, clockCfg)}
          className="btn-primary w-full flex items-center justify-center gap-2 text-sm"
        >
          <Save className="w-4 h-4" />
          ذخیره تنظیمات بات ساعت
        </button>
      </div>

      {/* Count Bot Configurator */}
      <div className="glass-card rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-cyan-400" />
            تنظیمات بات شمارشگر (Count Bot)
          </h3>
          {countBots.length > 0 && (
            <select
              value={selectedCountId}
              onChange={(e) => setSelectedCountId(e.target.value)}
              className="glass-input py-1.5 text-xs"
            >
              {countBots.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          )}
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">کانال هدف</label>
            <select
              value={countCfg.channelId || ''}
              onChange={(e) => setCountCfg({ ...countCfg, channelId: e.target.value })}
              className="glass-input w-full"
            >
              <option value="">انتخاب کانال...</option>
              {channels.map((c) => (
                <option key={c.cid} value={c.cid}>#{c.cid} — {c.channel_name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              الگو (متغیرها: {'{online}'}, {'{max}'}, {'{staff}'}, {'{channels}'}, {'{percent}'})
            </label>
            <input
              type="text"
              value={countCfg.template || ''}
              onChange={(e) => setCountCfg({ ...countCfg, template: e.target.value })}
              className="glass-input w-full"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              آیدی گروه‌های استاف (با کاما جدا کنید، مثال: 6,7,12)
            </label>
            <input
              type="text"
              value={(countCfg.staffGroupIds || []).join(',')}
              onChange={(e) =>
                setCountCfg({
                  ...countCfg,
                  staffGroupIds: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                })
              }
              className="glass-input w-full"
            />
          </div>

          <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-300">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={countCfg.excludeQueries ?? true}
                onChange={(e) => setCountCfg({ ...countCfg, excludeQueries: e.target.checked })}
              />
              حذف کلاینت‌های Query از شمارش
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={countCfg.excludeMusicBots ?? true}
                onChange={(e) => setCountCfg({ ...countCfg, excludeMusicBots: e.target.checked })}
              />
              حذف موزیک‌بات‌ها از شمارش
            </label>
          </div>
        </div>

        <button
          disabled={!selectedCountId}
          onClick={() => saveBot(selectedCountId, countCfg)}
          className="btn-primary w-full flex items-center justify-center gap-2 text-sm"
        >
          <Save className="w-4 h-4" />
          ذخیره تنظیمات بات شمارشگر
        </button>
      </div>
    </div>
  );
};
