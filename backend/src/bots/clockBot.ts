import { teaSpeak } from '../teaspeak/connector';

export interface ClockBotConfig {
  channelId: string;
  template: string; // e.g. "🕒 {time} | 📅 {shamsi}"
  timezone: string; // e.g. "Asia/Tehran"
  calendar: 'jalali' | 'gregorian';
  use24Hour: boolean;
  persianDigits: boolean;
  intervalSec: number;
  updateDescription?: boolean;
  descriptionTemplate?: string;
}

const lastClockNames = new Map<string, string>();

function toPersianDigits(str: string): string {
  const map = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return str.replace(/\d/g, (d) => map[parseInt(d, 10)]);
}

function formatDateYmd(date: Date, timeZone: string, calendar: 'persian' | 'gregory'): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value || '';
  const m = parts.find((p) => p.type === 'month')?.value || '';
  const d = parts.find((p) => p.type === 'day')?.value || '';
  // Strip any calendar era suffix (e.g. "AP") that some Node ICU builds append
  return `${y.replace(/\D/g, '')}/${m.replace(/\D/g, '')}/${d.replace(/\D/g, '')}`;
}

export function formatClockTemplate(cfg: ClockBotConfig, online = 0, max = 32): string {
  const now = new Date();
  const tz = cfg.timezone || 'Asia/Tehran';

  const timeOpts: Intl.DateTimeFormatOptions = {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: !cfg.use24Hour,
  };
  const timeSecOpts: Intl.DateTimeFormatOptions = {
    ...timeOpts,
    second: '2-digit',
  };

  const time = new Intl.DateTimeFormat('en-GB', timeOpts).format(now);
  const timeSec = new Intl.DateTimeFormat('en-GB', timeSecOpts).format(now);

  // Always YYYY/MM/DD regardless of Persian vs English digits
  const shamsiDate = formatDateYmd(now, tz, 'persian');
  const gregDate = formatDateYmd(now, tz, 'gregory');

  const weekday = new Intl.DateTimeFormat(cfg.calendar === 'jalali' ? 'fa-IR' : 'en-US', {
    timeZone: tz,
    weekday: 'long',
  }).format(now);

  const activeDate = cfg.calendar === 'gregorian' ? gregDate : shamsiDate;

  let result = (cfg.template || '🕒 {time} | 📅 {date}')
    .replace(/\{time\}/g, time)
    .replace(/\{time_sec\}/g, timeSec)
    .replace(/\{date\}/g, activeDate)
    .replace(/\{shamsi\}/g, shamsiDate)
    .replace(/\{gregorian\}/g, gregDate)
    .replace(/\{weekday\}/g, weekday)
    .replace(/\{tz\}/g, tz)
    .replace(/\{online\}/g, String(online))
    .replace(/\{max\}/g, String(max));

  if (cfg.persianDigits) {
    result = toPersianDigits(result);
  }

  // TeaSpeak channel name max length is 40 chars
  return result.slice(0, 40);
}

export async function runClockBotTick(botId: string, cfg: ClockBotConfig): Promise<string> {
  if (!cfg.channelId) {
    throw new Error('Target channelId is not configured');
  }

  let online = 0;
  let max = 32;
  if (cfg.template.includes('{online}') || cfg.template.includes('{max}')) {
    const info = await teaSpeak.getServerInfo().catch(() => null);
    if (info) {
      online = Math.max(0, info.virtualserver_clientsonline - info.virtualserver_queryclientsonline);
      max = info.virtualserver_maxclients;
    }
  }

  const nextName = formatClockTemplate(cfg, online, max);
  let prevName = lastClockNames.get(botId);

  if (prevName === undefined) {
    const chs = await teaSpeak.getChannelList().catch(() => []);
    const cur = chs.find((ch) => String(ch.cid) === String(cfg.channelId));
    if (cur?.channel_name === nextName && !cfg.updateDescription) {
      lastClockNames.set(botId, nextName);
      return `Unchanged ("${nextName}")`;
    }
    if (cur?.channel_name) {
      prevName = cur.channel_name;
    }
  }

  if (nextName !== prevName) {
    const props: Record<string, string> = { channel_name: nextName };
    if (cfg.updateDescription && cfg.descriptionTemplate) {
      props.channel_description = formatClockTemplate(
        { ...cfg, template: cfg.descriptionTemplate },
        online,
        max
      );
    }
    const res = await teaSpeak.editChannelDetailed(cfg.channelId, props);
    if (!res.ok) {
      if (res.code === 771) {
        lastClockNames.set(botId, nextName);
        return `Unchanged ("${nextName}")`;
      }
      throw new Error(`Failed to edit channel ${cfg.channelId}: ${res.message} (code ${res.code})`);
    }
    lastClockNames.set(botId, nextName);
    return `Updated channel #${cfg.channelId} -> "${nextName}"`;
  }

  return `Unchanged ("${nextName}")`;
}
