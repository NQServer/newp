import { EventEmitter } from 'events';
import { db, decryptSecret } from '../db/database';
import { TeaSpeakQueryClient, escapeTS, normalizeHostAndPort } from './queryClient';
import { TeaSpeakWebQueryClient } from './webQueryClient';
import {
  ServerProfile,
  TeaSpeakChannel,
  TeaSpeakClient,
  TeaSpeakQueryResponse,
  TeaSpeakServerInfo,
} from './types';

export class TeaSpeakConnector extends EventEmitter {
  private queryClient: TeaSpeakQueryClient | null = null;
  private webQueryClient: TeaSpeakWebQueryClient | null = null;
  private activeProfile: ServerProfile | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;

  public getActiveProfile(): ServerProfile | null {
    const row = db
      .prepare('SELECT * FROM server_profiles WHERE is_active = 1 ORDER BY id ASC LIMIT 1')
      .get() as any;

    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      mode: row.mode,
      host: row.host,
      voicePort: row.voice_port || 9987,
      sid: row.sid,
      queryPort: row.query_port,
      queryUser: row.query_user,
      queryPass: decryptSecret(row.query_pass_enc),
      botNickname: row.bot_nickname || 'Jacob',
      privilegeToken: decryptSecret(row.privilege_token_enc),
      webQueryUrl: row.webquery_url,
      apiKey: decryptSecret(row.api_key_enc),
      allowSelfSigned: Boolean(row.allow_self_signed),
      isActive: Boolean(row.is_active),
    };
  }

  public async initialize(): Promise<void> {
    this.disconnect();
    const profile = this.getActiveProfile();
    this.activeProfile = profile;
    if (!profile) return;

    if ((profile.mode === 'webquery' || profile.mode === 'hybrid') && profile.webQueryUrl && profile.apiKey) {
      this.webQueryClient = new TeaSpeakWebQueryClient(
        profile.webQueryUrl,
        profile.apiKey,
        profile.sid,
        profile.allowSelfSigned
      );
    }

    if ((profile.mode === 'serverquery' || profile.mode === 'hybrid') && profile.host) {
      this.queryClient = new TeaSpeakQueryClient(
        profile.host,
        profile.queryPort,
        profile.queryUser,
        profile.queryPass,
        profile.sid,
        profile.voicePort,
        profile.botNickname,
        profile.privilegeToken
      );

      this.queryClient.on('notify', (evt) => this.emit('notify', evt));
      this.queryClient.on('notifytextmessage', (data) => this.emit('textmessage', data));
      this.queryClient.on('notifycliententerview', (data) => this.emit('cliententer', data));
      this.queryClient.on('notifyclientleftview', (data) => this.emit('clientleave', data));
      this.queryClient.on('notifyclientmoved', (data) => this.emit('clientmove', data));

      this.queryClient.on('close', () => {
        this.emit('status', { connected: false });
        this.scheduleReconnect();
      });

      this.queryClient.on('error', (err) => {
        if (this.listenerCount('error') > 0) {
          this.emit('error', err);
        }
      });

      try {
        await this.queryClient.connect();
        this.emit('status', { connected: true });
      } catch (err: any) {
        if (this.listenerCount('error') > 0) {
          this.emit('error', err);
        }
        this.scheduleReconnect();
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      if (this.activeProfile?.host) {
        this.initialize().catch(() => {});
      }
    }, 10000);
  }

  public disconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.queryClient) {
      this.queryClient.disconnect();
      this.queryClient = null;
    }
    this.webQueryClient = null;
  }

  public getStatus() {
    const profile = this.activeProfile || this.getActiveProfile();
    return {
      configured: Boolean(profile && (profile.host || profile.webQueryUrl)),
      mode: profile?.mode || 'hybrid',
      serverQueryConnected: this.queryClient?.isConnected() || false,
      webQueryConfigured: this.webQueryClient?.isConfigured() || false,
      profileName: profile?.name || 'Unconfigured',
      botNickname: profile?.botNickname || 'Jacob',
    };
  }

  public async runCommand(
    cmdName: string,
    params: Record<string, string | number | boolean> = {},
    preferServerQuery = false
  ): Promise<TeaSpeakQueryResponse> {
    const profile = this.activeProfile || this.getActiveProfile();
    if (!profile) {
      throw new Error('No active TeaSpeak server profile');
    }

    const useSQ =
      preferServerQuery ||
      profile.mode === 'serverquery' ||
      (!this.webQueryClient?.isConfigured() && this.queryClient?.isConnected());

    if (useSQ && this.queryClient) {
      if (!this.queryClient.isConnected()) {
        await this.queryClient.connect();
      }
      const argList = Object.entries(params)
        .map(([k, v]) => {
          if (v === true) return `-${k}`;
          if (v === false || v === undefined || v === null) return '';
          return `${k}=${escapeTS(String(v))}`;
        })
        .filter(Boolean)
        .join(' ');
      const fullCmd = argList ? `${cmdName} ${argList}` : cmdName;
      return this.queryClient.execute(fullCmd);
    }

    if (this.webQueryClient?.isConfigured()) {
      return this.webQueryClient.execute(cmdName, params, true);
    }

    throw new Error('TeaSpeak ServerQuery & WebQuery are not connected');
  }

  public async usePrivilegeToken(token: string): Promise<TeaSpeakQueryResponse> {
    const res = await this.runCommand('tokenuse', { token });
    if (!res.ok) {
      return this.runCommand('privilegekeyuse', { token });
    }
    return res;
  }

  public async testConnection(testProfile: Partial<ServerProfile>): Promise<{
    serverQueryOk: boolean;
    webQueryOk: boolean;
    serverName?: string;
    version?: string;
    error?: string;
  }> {
    let serverQueryOk = false;
    let webQueryOk = false;
    let serverName = '';
    let version = '';
    const errors: string[] = [];

    if (testProfile.webQueryUrl && testProfile.apiKey) {
      try {
        const wq = new TeaSpeakWebQueryClient(
          testProfile.webQueryUrl,
          testProfile.apiKey,
          testProfile.sid || 1,
          testProfile.allowSelfSigned ?? true
        );
        const res = await wq.execute('serverinfo');
        if (res.ok && res.data[0]) {
          webQueryOk = true;
          serverName = res.data[0].virtualserver_name || serverName;
          version = res.data[0].virtualserver_version || version;
        } else {
          errors.push(`WebQuery: ${res.message} (${res.code})`);
        }
      } catch (err: any) {
        errors.push(`WebQuery: ${err.message}`);
      }
    }

    if (testProfile.host) {
      const norm = normalizeHostAndPort(testProfile.host, testProfile.voicePort || 9987);
      const sq = new TeaSpeakQueryClient(
        norm.host,
        testProfile.queryPort || 10101,
        testProfile.queryUser || 'serveradmin',
        testProfile.queryPass || '',
        testProfile.sid || 1,
        testProfile.voicePort || norm.parsedVoicePort,
        testProfile.botNickname || 'Jacob',
        testProfile.privilegeToken || ''
      );
      try {
        await sq.connect();
        const res = await sq.execute('serverinfo');
        if (res.ok && res.data[0]) {
          serverQueryOk = true;
          serverName = res.data[0].virtualserver_name || serverName;
          version = res.data[0].virtualserver_version || version;
        } else {
          errors.push(`ServerQuery: ${res.message}`);
        }
      } catch (err: any) {
        errors.push(`ServerQuery: ${err.message}`);
      } finally {
        sq.disconnect();
      }
    }

    return {
      serverQueryOk,
      webQueryOk,
      serverName: serverName || undefined,
      version: version || undefined,
      error: errors.length > 0 ? errors.join(' | ') : undefined,
    };
  }

  public async getServerInfo(): Promise<TeaSpeakServerInfo | null> {
    const res = await this.runCommand('serverinfo');
    if (!res.ok || !res.data[0]) return null;
    const d = res.data[0];
    return {
      virtualserver_name: d.virtualserver_name || 'TeaSpeak Server',
      virtualserver_clientsonline: parseInt(d.virtualserver_clientsonline || '0', 10),
      virtualserver_queryclientsonline: parseInt(d.virtualserver_queryclientsonline || '0', 10),
      virtualserver_maxclients: parseInt(d.virtualserver_maxclients || '32', 10),
      virtualserver_uptime: parseInt(d.virtualserver_uptime || '0', 10),
      virtualserver_channelsonline: parseInt(d.virtualserver_channelsonline || '0', 10),
      virtualserver_platform: d.virtualserver_platform || 'Linux',
      virtualserver_version: d.virtualserver_version || 'TeaSpeak',
      virtualserver_total_ping: parseFloat(d.virtualserver_total_ping || '0'),
      virtualserver_total_packetloss_total: parseFloat(d.virtualserver_total_packetloss_total || '0'),
      virtualserver_bytes_uploaded: parseInt(d.virtualserver_bytes_uploaded || '0', 10),
      virtualserver_bytes_downloaded: parseInt(d.virtualserver_bytes_downloaded || '0', 10),
    };
  }

  public async getChannelList(): Promise<TeaSpeakChannel[]> {
    const res = await this.runCommand('channellist', { topic: true, flags: true, limits: true });
    return (res.data || []) as unknown as TeaSpeakChannel[];
  }

  public async getClientList(): Promise<TeaSpeakClient[]> {
    const res = await this.runCommand('clientlist', {
      uid: true,
      groups: true,
      times: true,
      info: true,
      country: true,
      voice: true,
    });
    return (res.data || []) as unknown as TeaSpeakClient[];
  }

  public async editChannelDetailed(
    cid: string | number,
    props: Record<string, string | number>
  ): Promise<{ ok: boolean; code: number; message: string }> {
    let res = await this.runCommand('channeledit', { cid, ...props });
    if (!res.ok && res.code !== 771 && this.queryClient?.isConnected()) {
      res = await this.runCommand('channeledit', { cid, ...props }, true).catch(() => res);
    }
    return { ok: res.ok, code: res.code, message: res.message };
  }

  public async editChannel(cid: string | number, props: Record<string, string | number>): Promise<boolean> {
    const res = await this.editChannelDetailed(cid, props);
    return res.ok;
  }

  public async editClient(clid: string | number, props: Record<string, string | number>): Promise<boolean> {
    const res = await this.runCommand('clientedit', { clid, ...props }, true);
    return res.ok;
  }

  public async sendTextMessage(
    targetMode: 1 | 2 | 3,
    target: string | number,
    msg: string,
    preferServerQuery = false
  ): Promise<boolean> {
    let res = await this.runCommand(
      'sendtextmessage',
      { targetmode: targetMode, target, msg },
      preferServerQuery
    );
    if (!res.ok && !preferServerQuery && this.queryClient?.isConnected()) {
      res = await this.runCommand(
        'sendtextmessage',
        { targetmode: targetMode, target, msg },
        true
      ).catch(() => res);
    }
    return res.ok;
  }

  public async moveClient(clid: string | number, cid: string | number): Promise<boolean> {
    const res = await this.runCommand('clientmove', { clid, cid });
    return res.ok;
  }

  public async kickClient(clid: string | number, reasonid: 4 | 5 = 5, reasonmsg = 'Kicked by Jacob Panel'): Promise<boolean> {
    const res = await this.runCommand('clientkick', { clid, reasonid, reasonmsg });
    return res.ok;
  }

  public async pokeClient(
    clid: string | number,
    msg: string,
    preferServerQuery = false
  ): Promise<boolean> {
    let res = await this.runCommand('clientpoke', { clid, msg }, preferServerQuery);
    if (!res.ok && !preferServerQuery && this.queryClient?.isConnected()) {
      res = await this.runCommand('clientpoke', { clid, msg }, true).catch(() => res);
    }
    return res.ok;
  }

  public async createTeaSpeakApiKey(scope: 'manage' | 'write' | 'read' = 'manage', lifetime = 0) {
    return this.runCommand('apikeyadd', { scope, lifetime }, true);
  }

  public async listTeaSpeakApiKeys() {
    return this.runCommand('apikeylist', {}, true);
  }

  public async deleteTeaSpeakApiKey(id: string | number) {
    return this.runCommand('apikeydel', { id }, true);
  }

  public async getClientInfo(clid: string | number) {
    const res = await this.runCommand('clientinfo', { clid });
    return res.ok && res.data[0] ? res.data[0] : null;
  }

  public async createChannel(props: Record<string, string | number>) {
    return this.runCommand('channelcreate', props);
  }

  public async deleteChannel(cid: string | number, force = true) {
    return this.runCommand('channeldelete', { cid, force: force ? 1 : 0 });
  }

  public async setClientChannelGroup(cgid: string | number, cid: string | number, cldbid: string | number) {
    return this.runCommand('setclientchannelgroup', { cgid, cid, cldbid });
  }

  public async createServerGroup(name: string) {
    return this.runCommand('servergroupadd', { name: name.slice(0, 30) }, true);
  }

  public async deleteServerGroup(sgid: string | number, force = true) {
    return this.runCommand('servergroupdel', { sgid, force: force ? 1 : 0 }, true);
  }

  public async addClientToServerGroup(sgid: string | number, cldbid: string | number) {
    return this.runCommand('servergroupaddclient', { sgid, cldbid }, true);
  }

  public async removeClientFromServerGroup(sgid: string | number, cldbid: string | number) {
    return this.runCommand('servergroupdelclient', { sgid, cldbid }, true);
  }

  public async listServerGroups() {
    return this.runCommand('servergrouplist', {}, true);
  }

  public async findServerGroupIdByName(keyword: string): Promise<string> {
    const clean = keyword.trim().toLowerCase();
    if (!clean) return '';
    const res = await this.listServerGroups().catch(() => null);
    if (!res?.ok || !Array.isArray(res.data)) return '';
    const regular = res.data.filter((g) => String(g.type ?? '1') === '1');
    const pool = regular.length > 0 ? regular : res.data;
    const match =
      pool.find((g) => String(g.name || '').trim().toLowerCase() === clean) ||
      pool.find((g) => String(g.name || '').toLowerCase().includes(clean));
    return match?.sgid ? String(match.sgid) : '';
  }

  public async createMusicBot(cid?: string | number) {
    let res = await this.runCommand('musicbotcreate', cid ? { cid } : {}, true);
    if (!res.ok && cid) {
      res = await this.runCommand('musicbotcreate', {}, true);
    }
    return res;
  }

  public async spawnAndConfigureMusicBot(opts: {
    channelId?: string;
    nickname?: string;
    description?: string;
    volume?: number;
    mode?: 'voice' | 'whisper';
  }): Promise<{ botId: string; clid: string }> {
    const createRes = await this.createMusicBot(opts.channelId);
    if (!createRes.ok) {
      throw new Error(`musicbotcreate failed: ${createRes.message || 'Unknown error'} (code ${createRes.code})`);
    }
    const row = createRes.data?.[0] || {};
    const botId = String(row.bot_id || row.id || row.clid || '');
    let clid = String(row.clid || '');

    // If TeaSpeak only returned bot_id without clid, locate the spawned musicbot in clientlist
    if (!clid) {
      const clients = await this.getClientList().catch(() => []);
      const musicClients = clients.filter((c) => String(c.client_type) === '2');
      if (musicClients.length > 0) {
        const match = musicClients.find((c) => String(c.client_database_id) === botId) || musicClients[musicClients.length - 1];
        clid = String(match.clid || '');
      }
    }
    if (!clid) clid = botId;

    if (clid) {
      if (opts.channelId) {
        await this.moveClient(clid, opts.channelId).catch(() => {});
      }
      const editProps: Record<string, string | number> = {};
      if (opts.nickname) editProps.client_nickname = opts.nickname.slice(0, 30);
      if (opts.description) editProps.client_description = opts.description;
      if (Object.keys(editProps).length > 0) {
        await this.editClient(clid, editProps).catch(() => {});
      }
      if (typeof opts.volume === 'number') {
        await this.sendMusicBotCommand(clid, `volume ${opts.volume}`, false).catch(() => {});
      }
      if (opts.mode) {
        await this.sendMusicBotCommand(clid, `mode ${opts.mode}`, false).catch(() => {});
      }
    }

    return { botId: String(botId || clid), clid: String(clid) };
  }

  public async deleteMusicBot(botId: string | number) {
    return this.runCommand('musicbotdelete', { bot_id: botId }, true);
  }

  public async assignMusicBotPlaylist(botId: string | number, playlistId: string | number) {
    return this.runCommand('musicbotplaylistassign', { bot_id: botId, playlist_id: playlistId }, true);
  }

  public async sendMusicBotCommand(targetClientId: string | number, mbotCommand: string, inChannel = false) {
    return this.sendTextMessage(inChannel ? 2 : 1, targetClientId, `.mbot ${mbotCommand}`);
  }
}

export const teaSpeak = new TeaSpeakConnector();
