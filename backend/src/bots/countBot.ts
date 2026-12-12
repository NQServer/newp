import { teaSpeak } from '../teaspeak/connector';

export interface CountBotConfig {
  mode?: 'online' | 'staff';
  channelId: string;
  template: string; // e.g. "[cspacer]❖[ Sᴜᴘᴘᴏʀᴛ Oɴʟɪɴᴇ: {staff} ]❖"
  excludeQueries: boolean;
  excludeMusicBots: boolean;
  excludeAfkStaff?: boolean;
  afkMaxIdleMinutes?: number;
  staffGroupIds: string[];
  watchChannelId?: string;
  intervalSec: number;
  updateDescription?: boolean;
  descriptionTemplate?: string;
}

const lastCountNames = new Map<string, string>();

export async function runCountBotTick(botId: string, cfg: CountBotConfig): Promise<string> {
  if (!cfg.channelId) {
    throw new Error('Target channelId is not configured');
  }

  const [serverInfo, clients] = await Promise.all([
    teaSpeak.getServerInfo(),
    teaSpeak.getClientList(),
  ]);

  const filteredClients = clients.filter((c) => {
    if (cfg.excludeQueries && c.client_type === '1') return false;
    if (cfg.excludeMusicBots && (c.client_type === '2' || c.client_nickname?.startsWith('MusicBot'))) {
      return false;
    }
    return true;
  });

  const onlineCount = filteredClients.length;
  const maxClients = serverInfo?.virtualserver_maxclients ?? 32;
  const channelsCount = serverInfo?.virtualserver_channelsonline ?? 0;

  const staffGroups = new Set((cfg.staffGroupIds || []).map((g) => String(g).trim()).filter(Boolean));
  const afkLimitMs = (cfg.afkMaxIdleMinutes || 15) * 60 * 1000;

  const staffCount = staffGroups.size
    ? filteredClients.filter((c) => {
        const groups = (c.client_servergroups || '').split(',').map((g) => g.trim());
        if (!groups.some((g) => staffGroups.has(g))) return false;
        if (cfg.excludeAfkStaff && parseInt(c.client_idle_time || '0', 10) >= afkLimitMs) {
          return false;
        }
        return true;
      }).length
    : 0;

  const channelUsers = cfg.watchChannelId
    ? filteredClients.filter((c) => String(c.cid) === String(cfg.watchChannelId)).length
    : 0;

  const defaultTpl =
    cfg.mode === 'staff'
      ? '[cspacer]❖[ Sᴜᴘᴘᴏʀᴛ Oɴʟɪɴᴇ: {staff} ]❖'
      : '[cspacer]❖[ Oɴʟɪɴᴇ: {online}/{max} ]❖';

  const formatStr = (tpl: string) =>
    tpl
      .replace(/\{online\}/g, String(onlineCount))
      .replace(/\{max\}/g, String(maxClients))
      .replace(/\{staff\}/g, String(staffCount))
      .replace(/\{channels\}/g, String(channelsCount))
      .replace(/\{channel_users\}/g, String(channelUsers))
      .replace(/\{percent\}/g, String(maxClients > 0 ? Math.round((onlineCount / maxClients) * 100) : 0));

  const nextName = formatStr(cfg.template || defaultTpl).slice(0, 40);
  let prevName = lastCountNames.get(botId);

  if (prevName === undefined) {
    const chs = await teaSpeak.getChannelList().catch(() => []);
    const cur = chs.find((ch) => String(ch.cid) === String(cfg.channelId));
    if (cur?.channel_name === nextName && !cfg.updateDescription) {
      lastCountNames.set(botId, nextName);
      return `Unchanged ("${nextName}")`;
    }
    if (cur?.channel_name) {
      prevName = cur.channel_name;
    }
  }

  if (nextName !== prevName) {
    const props: Record<string, string> = { channel_name: nextName };
    if (cfg.updateDescription && cfg.descriptionTemplate) {
      props.channel_description = formatStr(cfg.descriptionTemplate);
    }
    const res = await teaSpeak.editChannelDetailed(cfg.channelId, props);
    if (!res.ok) {
      if (res.code === 771) {
        lastCountNames.set(botId, nextName);
        return `Unchanged ("${nextName}")`;
      }
      throw new Error(`Failed to edit channel ${cfg.channelId}: ${res.message} (code ${res.code})`);
    }
    lastCountNames.set(botId, nextName);
    return `Updated channel #${cfg.channelId} -> "${nextName}"`;
  }

  return `Unchanged ("${nextName}")`;
}
