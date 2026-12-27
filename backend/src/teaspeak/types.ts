export type ConnectionMode = 'hybrid' | 'webquery' | 'serverquery';

export interface ServerProfile {
  id: number;
  name: string;
  mode: ConnectionMode;
  host: string;
  voicePort: number;
  sid: number;
  queryPort: number;
  queryUser: string;
  queryPass: string;
  botNickname: string;
  privilegeToken: string;
  webQueryUrl: string;
  apiKey: string;
  allowSelfSigned: boolean;
  isActive: boolean;
}

export interface TeaSpeakServerInfo {
  virtualserver_name: string;
  virtualserver_clientsonline: number;
  virtualserver_queryclientsonline: number;
  virtualserver_maxclients: number;
  virtualserver_uptime: number;
  virtualserver_channelsonline: number;
  virtualserver_platform: string;
  virtualserver_version: string;
  virtualserver_total_ping?: number;
  virtualserver_total_packetloss_total?: number;
  virtualserver_bytes_uploaded?: number;
  virtualserver_bytes_downloaded?: number;
}

export interface TeaSpeakChannel {
  cid: string;
  pid: string;
  channel_order: string;
  channel_name: string;
  channel_topic?: string;
  total_clients: string;
  channel_maxclients?: string;
  channel_flag_permanent?: string;
}

export interface TeaSpeakClient {
  clid: string;
  cid: string;
  client_database_id: string;
  client_unique_identifier?: string;
  client_nickname: string;
  client_type: string;
  client_servergroups?: string;
  client_idle_time?: string;
  client_platform?: string;
  client_version?: string;
  client_country?: string;
  client_input_muted?: string;
  client_output_muted?: string;
}

export interface TeaSpeakQueryResponse<T = Record<string, string>> {
  ok: boolean;
  code: number;
  message: string;
  data: T[];
}

export interface BotRecord {
  id: string;
  name: string;
  type: 'clock' | 'count' | 'music' | 'automation';
  enabled: boolean;
  status: 'running' | 'stopped' | 'error';
  config: Record<string, any>;
  last_run: string | null;
  last_error: string;
  created_at: string;
}
