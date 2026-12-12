import { teaSpeak } from '../teaspeak/connector';

export interface CountBotConfig {
  channelId: string;
  template: string; // e.g. "👥 Online: {online}/{max} | Staff: {staff}"
  excludeQueries: boolean;
  excludeMusicBots: boolean;
  staffGroupIds: string[]; // Server group IDs to count as staff
  watchChannelId?: string; // Optional specific channel to count users in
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
  const staffCount = staffGroups.size
    ? filteredClients.filter((c) => {
        const groups = (c.client_servergroups || '').split(',').map((g) => g.trim());
        return groups.some((g) => staffGroups.has(g));
      }).length
    : 0;

  const channelUsers = cfg.watchChannelId
    ? filteredClients.filter((c) => String(c.cid) === String(cfg.watchChannelId)).length
    : 0;

  const formatStr = (tpl: string) =>
    tpl
      .replace(/\{online\}/g, String(onlineCount))
      .replace(/\{max\}/g, String(maxClients))
      .replace(/\{staff\}/g, String(staffCount))
      .replace(/\{channels\}/g, String(channelsCount))
      .replace(/\{channel_users\}/g, String(channelUsers))
      .replace(/\{percent\}/g, String(maxClients > 0 ? Math.round((onlineCount / maxClients) * 100) : 0));

  const nextName = formatStr(cfg.template || '👥 Online: {online}/{max}').slice(0, 40);
  const prevName = lastCountNames.get(botId);

  if (nextName !== prevName) {
    const props: Record<string, string> = { channel_name: nextName };
    if (cfg.updateDescription && cfg.descriptionTemplate) {
      props.channel_description = formatStr(cfg.descriptionTemplate);
    }
    const ok = await teaSpeak.editChannel(cfg.channelId, props);
    if (!ok) {
      throw new Error(`Failed to edit channel ${cfg.channelId}`);
    }
    lastCountNames.set(botId, nextName);
    return `Updated channel #${cfg.channelId} -> "${nextName}"`;
  }

  return `Unchanged ("${nextName}")`;
}
