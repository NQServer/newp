import { spawn, execFile, ChildProcess } from 'child_process';
import { promisify } from 'util';
import { EventEmitter } from 'events';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import * as tsClientPkg from '@honeybbq/teamspeak-client';
import {
  Client,
  generateIdentity,
  identityFromString,
  clientMove,
  listClients,
  sendTextMessage,
  getClientInfo,
} from '@honeybbq/teamspeak-client';
import { config } from '../config';
import { db, audioDir } from '../db/database';
import { normalizeHostAndPort, escapeTS } from './queryClient';
import { teaSpeak } from './connector';

const execFileAsync = promisify(execFile);

function extractUid(identity: any): string {
  if (!identity) return '';
  for (const k of ['uid', 'uniqueId', 'uniqueID', 'clientUniqueIdentifier']) {
    if (typeof identity[k] === 'string' && identity[k]) return identity[k];
  }
  for (const fn of ['getUid', 'uidString', 'uniqueId']) {
    if (typeof identity[fn] === 'function') {
      try {
        const v = identity[fn]();
        if (typeof v === 'string' && v) return v;
      } catch {
        // Ignore
      }
    }
  }
  return '';
}

function encodeComplex(val: any, depth = 0): any {
  if (depth > 8 || val === null || val === undefined) return val;
  if (typeof val === 'bigint') return { __type: 'bigint', v: val.toString() };
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return val;

  // Node.js crypto KeyObject (private / public / secret)
  if (typeof val === 'object' && typeof val.export === 'function' && typeof val.type === 'string') {
    try {
      if (val.type === 'private') {
        const der = val.export({ format: 'der', type: 'pkcs8' }) as Buffer;
        return { __type: 'privkey', v: der.toString('base64') };
      }
      if (val.type === 'public') {
        const der = val.export({ format: 'der', type: 'spki' }) as Buffer;
        return { __type: 'pubkey', v: der.toString('base64') };
      }
      if (val.type === 'secret') {
        const raw = val.export() as Buffer;
        return { __type: 'seckey', v: raw.toString('base64') };
      }
    } catch {
      // Fall through
    }
  }

  if (Buffer.isBuffer(val)) {
    return { __type: 'buffer', v: val.toString('base64') };
  }
  if (val instanceof Uint8Array) {
    return { __type: 'u8', v: Buffer.from(val).toString('base64') };
  }
  if (val instanceof ArrayBuffer) {
    return { __type: 'ab', v: Buffer.from(val).toString('base64') };
  }
  if (Array.isArray(val)) {
    return val.map((item) => encodeComplex(item, depth + 1));
  }
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const key of Object.getOwnPropertyNames(val)) {
      const prop = val[key];
      if (typeof prop === 'function') continue;
      out[key] = encodeComplex(prop, depth + 1);
    }
    return out;
  }
  return undefined;
}

function decodeComplex(val: any): any {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(decodeComplex);
  if (val.__type === 'bigint') return BigInt(val.v);
  if (val.__type === 'buffer') return Buffer.from(val.v, 'base64');
  if (val.__type === 'u8') return new Uint8Array(Buffer.from(val.v, 'base64'));
  if (val.__type === 'ab') {
    const b = Buffer.from(val.v, 'base64');
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  }
  if (val.__type === 'privkey') {
    return crypto.createPrivateKey({ key: Buffer.from(val.v, 'base64'), format: 'der', type: 'pkcs8' });
  }
  if (val.__type === 'pubkey') {
    return crypto.createPublicKey({ key: Buffer.from(val.v, 'base64'), format: 'der', type: 'spki' });
  }
  if (val.__type === 'seckey') {
    return crypto.createSecretKey(Buffer.from(val.v, 'base64'));
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(val)) {
    out[k] = decodeComplex(v);
  }
  return out;
}

async function serializeIdentity(identity: any): Promise<string> {
  const origUid = extractUid(identity);
  const pkgAny = tsClientPkg as any;

  const candidates: string[] = [];
  if (typeof pkgAny.identityToString === 'function') {
    try {
      const s = await Promise.resolve(pkgAny.identityToString(identity));
      if (typeof s === 'string' && s && s !== '[object Object]') candidates.push(s);
    } catch {
      // Ignore
    }
  }
  for (const fn of ['exportString', 'export', 'serialize', 'toBase64']) {
    if (typeof identity?.[fn] === 'function') {
      try {
        const s = await Promise.resolve(identity[fn]());
        if (typeof s === 'string' && s && s !== '[object Object]') candidates.push(s);
      } catch {
        // Ignore
      }
    }
  }

  // Verify round-trip with identityFromString before trusting any string export
  for (const s of candidates) {
    try {
      const check = await Promise.resolve(identityFromString(s));
      if (check && typeof check === 'object') {
        const checkUid = extractUid(check);
        if (!origUid || !checkUid || origUid === checkUid) {
          return s;
        }
      }
    } catch {
      // Exported string couldn't be round-tripped; try next or fallback
    }
  }

  return 'JSON2:' + JSON.stringify(encodeComplex(identity));
}

async function deserializeIdentity(raw: string | undefined, secLevel: number, onLog?: (m: string) => void): Promise<any> {
  if (!raw || raw === '[object Object]' || !raw.trim()) {
    return null;
  }

  if (raw.startsWith('JSON2:')) {
    try {
      const template = await Promise.resolve(generateIdentity(secLevel));
      const parsed = decodeComplex(JSON.parse(raw.slice(6)));
      const restored = Object.create(Object.getPrototypeOf(template));
      Object.assign(restored, parsed);
      return restored;
    } catch (err: any) {
      onLog?.(`Identity JSON2 restore failed: ${err?.message || err}`);
      return null;
    }
  }

  if (raw.startsWith('JSON:')) {
    onLog?.('Upgrading legacy identity format to permanent identity...');
    return null;
  }

  try {
    return await Promise.resolve(identityFromString(raw));
  } catch (err: any) {
    onLog?.(`identityFromString failed: ${err?.message || err}`);
    return null;
  }
}

class OggOpusDemuxer {
  private buffer = Buffer.alloc(0);
  private packetParts: Buffer[] = [];
  private headerCount = 0;

  public push(chunk: Buffer, onPacket: (packet: Buffer) => void): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 27) {
      if (
        this.buffer[0] !== 0x4f ||
        this.buffer[1] !== 0x67 ||
        this.buffer[2] !== 0x67 ||
        this.buffer[3] !== 0x53
      ) {
        const idx = this.buffer.indexOf('OggS', 1);
        if (idx === -1) {
          this.buffer = Buffer.alloc(0);
          return;
        }
        this.buffer = this.buffer.subarray(idx);
        if (this.buffer.length < 27) return;
      }

      const pageSegments = this.buffer[26];
      const headerLen = 27 + pageSegments;
      if (this.buffer.length < headerLen) return;

      let bodyLen = 0;
      for (let i = 0; i < pageSegments; i++) {
        bodyLen += this.buffer[27 + i];
      }

      const totalPageLen = headerLen + bodyLen;
      if (this.buffer.length < totalPageLen) return;

      let offset = headerLen;
      for (let i = 0; i < pageSegments; i++) {
        const segLen = this.buffer[27 + i];
        if (segLen > 0) {
          this.packetParts.push(this.buffer.subarray(offset, offset + segLen));
          offset += segLen;
        }
        if (segLen < 255) {
          const fullPacket =
            this.packetParts.length === 1
              ? this.packetParts[0]
              : Buffer.concat(this.packetParts);
          this.packetParts = [];

          if (fullPacket.length > 0) {
            if (this.headerCount < 2) {
              const headStr = fullPacket.subarray(0, 8).toString('ascii');
              if (headStr === 'OpusHead' || headStr === 'OpusTags') {
                this.headerCount++;
                continue;
              }
              this.headerCount = 2;
            }
            onPacket(fullPacket);
          }
        }
      }

      this.buffer = this.buffer.subarray(totalPageLen);
    }
  }
}

export interface AudioEqOptions {
  eqPreset?: string;
  eqBass?: number;
  eqLowMid?: number;
  eqMid?: number;
  eqHighMid?: number;
  eqTreble?: number;
  loudnorm?: boolean;
}

const EQ_PRESETS: Record<string, [number, number, number, number, number]> = {
  flat: [0, 0, 0, 0, 0],
  bass_boost: [7, 4, 0, -1, 1],
  vocal: [-2, 0, 4, 5, 2],
  pop: [-1, 2, 4, 2, -1],
  rock: [5, 2, -1, 3, 5],
  electronic: [6, 3, -1, 2, 5],
  treble_boost: [0, 0, 1, 4, 7],
  soft: [2, 1, 0, -2, -3],
};

function buildAudioFilterChain(eq?: AudioEqOptions): string {
  const filters: string[] = [];
  const preset = eq?.eqPreset || 'flat';
  const bands: [number, number, number, number, number] =
    preset !== 'custom' && EQ_PRESETS[preset]
      ? EQ_PRESETS[preset]
      : [
          Number(eq?.eqBass || 0),
          Number(eq?.eqLowMid || 0),
          Number(eq?.eqMid || 0),
          Number(eq?.eqHighMid || 0),
          Number(eq?.eqTreble || 0),
        ];

  const freqs = [60, 230, 910, 3600, 14000];
  bands.forEach((gain, idx) => {
    const clamped = Math.max(-12, Math.min(12, Number(gain) || 0));
    if (clamped !== 0) {
      filters.push(`equalizer=f=${freqs[idx]}:t=q:w=1.1:g=${clamped}`);
    }
  });

  if (eq?.loudnorm) {
    filters.push('alimiter=level_in=1:level_out=1:limit=0.95:attack=5:release=50');
  }
  filters.push('aresample=48000:first_pts=0');
  return filters.join(',');
}

function scalePcmVolume(pcm: Buffer, volumePct: number): Buffer {
  const gain = Math.max(0, Math.min(1, volumePct / 100));
  if (Math.abs(gain - 1) < 0.005) return pcm;
  const out = Buffer.allocUnsafe(pcm.length);
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const sample = pcm.readInt16LE(i);
    const scaled = Math.max(-32768, Math.min(32767, Math.round(sample * gain)));
    out.writeInt16LE(scaled, i);
  }
  return out;
}

export interface VoiceBotSession {
  botId: string;
  client: Client;
  clid: string;
  identityString: string;
  connected: boolean;
  decoderProc: ChildProcess | null;
  encoderProc: ChildProcess | null;
  frameQueue: Buffer[];
  senderTimer: NodeJS.Timeout | null;
  pacerActive: boolean;
  paused: boolean;
  manualStop: boolean;
  volume: number;
  playedMs: number;
  prebufferFrames: number;
  currentUrl: string;
  quality: 'low' | 'medium' | 'high' | 'studio';
  onTrackEnd?: () => void;
}

class VoiceClientManager extends EventEmitter {
  private sessions = new Map<string, VoiceBotSession>();

  public isConnected(botId: string): boolean {
    const s = this.sessions.get(botId);
    return Boolean(s && s.connected);
  }

  public getSession(botId: string): VoiceBotSession | undefined {
    return this.sessions.get(botId);
  }

  public getConnectedClids(): Set<string> {
    const set = new Set<string>();
    for (const s of this.sessions.values()) {
      if (s.connected && s.clid) set.add(String(s.clid));
    }
    return set;
  }

  public async getChannelListenersCount(botId: string, channelId: string): Promise<number | null> {
    const session = this.sessions.get(botId);
    if (!session || !session.connected || !channelId) return null;
    try {
      const clRes: any = await listClients(session.client);
      const cls: any[] = Array.isArray(clRes) ? clRes : clRes?.clients || [];
      const botClids = this.getConnectedClids();
      const targetCid = String(channelId);

      return cls.filter((c) => {
        const cid = String(c.cid ?? c.channelId ?? c.ctid ?? '');
        const clid = String(c.clid ?? c.clientId ?? '');
        const ctype = c.client_type !== undefined ? String(c.client_type) : c.type !== undefined ? String(c.type) : '0';
        if (cid !== targetCid) return false;
        if (clid && (clid === String(session.clid) || botClids.has(clid))) return false;
        if (ctype !== '0') return false;
        return true;
      }).length;
    } catch {
      return null;
    }
  }

  public async connectBotClient(opts: {
    botId: string;
    nickname: string;
    serverAddress?: string;
    channelId?: string;
    channelPassword?: string;
    serverPassword?: string;
    securityLevel?: number;
    identityString?: string;
    onLog?: (msg: string) => void;
    onDisconnected?: (reason: string) => void;
    onTextMessage?: (msg: { invokerId: string; invokerName: string; message: string; targetMode?: number }) => void;
    onChannelActivity?: () => void;
  }): Promise<{ clid: string; identityString: string }> {
    await this.disconnectBotClient(opts.botId).catch(() => {});

    const profile = teaSpeak.getActiveProfile();
    let address = '';
    if (opts.serverAddress && opts.serverAddress.trim()) {
      const norm = normalizeHostAndPort(opts.serverAddress.trim(), profile?.voicePort || 9987);
      const port = norm.parsedVoicePort || profile?.voicePort || 9987;
      address = `${norm.host}:${port}`;
    } else if (profile && profile.host) {
      const norm = normalizeHostAndPort(profile.host, profile.voicePort || 9987);
      const voicePort = profile.voicePort || norm.parsedVoicePort || 9987;
      address = `${norm.host}:${voicePort}`;
    } else {
      throw new Error('آدرس سرور و پورت ویس (مثال: 92.114.50.45:9988) وارد نشده است.');
    }

    const secLevel = Math.max(8, Math.min(20, opts.securityLevel || 8));

    // 1. Check dedicated bot_identities table first, then fallback to opts.identityString
    const savedRow = db
      .prepare('SELECT identity_string, uid FROM bot_identities WHERE bot_id = ?')
      .get(opts.botId) as { identity_string: string; uid: string } | undefined;

    const candidateRaw =
      (savedRow?.identity_string && savedRow.identity_string !== '[object Object]' ? savedRow.identity_string : '') ||
      (opts.identityString && opts.identityString !== '[object Object]' ? opts.identityString : '');

    let identity = await deserializeIdentity(candidateRaw, secLevel, opts.onLog);
    let exportedIdentity = candidateRaw;

    if (identity) {
      const uid = extractUid(identity) || savedRow?.uid || '';
      const method = candidateRaw.startsWith('JSON2:') ? 'JSON2' : 'exportString';
      opts.onLog?.(`Loaded persistent identity [${method}]${uid ? ` (uid=${uid})` : ''}`);
      // Ensure bot_identities table is synced if it came from opts.identityString
      if (!savedRow || savedRow.identity_string === '[object Object]') {
        exportedIdentity = await serializeIdentity(identity);
        db.prepare(
          'INSERT OR REPLACE INTO bot_identities (bot_id, identity_string, uid, security_level) VALUES (?, ?, ?, ?)'
        ).run(opts.botId, exportedIdentity, uid, secLevel);
      }
    } else {
      identity = await Promise.resolve(generateIdentity(secLevel));
      exportedIdentity = await serializeIdentity(identity);
      const uid = extractUid(identity);
      db.prepare(
        'INSERT OR REPLACE INTO bot_identities (bot_id, identity_string, uid, security_level) VALUES (?, ?, ?, ?)'
      ).run(opts.botId, exportedIdentity, uid, secLevel);
      const method = exportedIdentity.startsWith('JSON2:') ? 'JSON2' : 'exportString';
      opts.onLog?.(`Generated & saved new unique identity [${method}]${uid ? ` (uid=${uid})` : ''}`);
    }

    const nick = (opts.nickname || 'Jacob Bot').slice(0, 30);
    opts.onLog?.(`Connecting UDP client "${nick}" -> ${address} (level ${secLevel})...`);

    const client = new Client(identity, address, nick, {
      serverPassword: opts.serverPassword || undefined,
      defaultChannelPassword: opts.channelPassword || undefined,
    });

    const session: VoiceBotSession = {
      botId: opts.botId,
      client,
      clid: '',
      identityString: exportedIdentity,
      connected: false,
      decoderProc: null,
      encoderProc: null,
      frameQueue: [],
      senderTimer: null,
      pacerActive: false,
      paused: false,
      manualStop: false,
      volume: 50,
      playedMs: 0,
      prebufferFrames: 8,
      currentUrl: '',
      quality: 'high',
    };

    const cAny = client as any;

    cAny.on('connected', (info: any) => {
      if (info?.selfId || info?.clid) {
        session.clid = String(info.selfId || info.clid);
      }
    });

    cAny.on('error', (err: Error) => {
      opts.onLog?.(`Client socket error: ${err?.message || err}`);
    });

    client.on('disconnected', (err?: Error) => {
      session.connected = false;
      this.stopAudio(opts.botId);
      this.sessions.delete(opts.botId);
      opts.onDisconnected?.(err?.message || 'Disconnected');
    });

    let lastTmSig = '';
    let lastTmAt = 0;
    const dispatchTextMessage = (msg: any) => {
      if (!opts.onTextMessage || !msg) return;
      const invokerId = String(
        msg.invokerId ?? msg.invokerid ?? msg.invoker?.clid ?? msg.invoker?.id ?? ''
      );
      if (session.clid && invokerId === String(session.clid)) return;
      const invokerName = String(
        msg.invokerName ?? msg.invokername ?? msg.invoker?.name ?? msg.invoker?.nickname ?? ''
      );
      const message = String(msg.message ?? msg.msg ?? msg.text ?? '');
      const targetMode = Number(msg.targetMode ?? msg.targetmode ?? 2);
      const now = Date.now();
      const sig = `${invokerId}:${message}`;
      if (sig === lastTmSig && now - lastTmAt < 150) return;
      lastTmSig = sig;
      lastTmAt = now;
      opts.onTextMessage({ invokerId, invokerName, message, targetMode });
    };
    cAny.on('textMessage', dispatchTextMessage);
    cAny.on('textmessage', dispatchTextMessage);

    const triggerActivity = () => {
      if (opts.onChannelActivity) {
        setTimeout(() => opts.onChannelActivity?.(), 250);
      }
    };
    cAny.on('clientEnter', triggerActivity);
    cAny.on('clientLeave', triggerActivity);
    cAny.on('clientMoved', triggerActivity);

    await client.connect();
    await client.waitConnected(AbortSignal.timeout(15_000));
    session.connected = true;

    if (cAny.selfId || cAny.clid || cAny.clientId || cAny.myClid) {
      session.clid = String(cAny.selfId || cAny.clid || cAny.clientId || cAny.myClid);
    } else {
      try {
        const clRes: any = await listClients(client);
        const cls: any[] = Array.isArray(clRes) ? clRes : clRes?.clients || [];
        const self = cls.find((c) => c.client_nickname === nick || c.nickname === nick);
        if (self?.clid || self?.clientId) {
          session.clid = String(self.clid || self.clientId);
        }
      } catch {
        // Ignore
      }
    }

    if (opts.channelId && session.clid) {
      try {
        await clientMove(
          client,
          Number(session.clid),
          BigInt(opts.channelId),
          opts.channelPassword || undefined
        );
      } catch (mvErr: any) {
        opts.onLog?.(`Channel move warning (#${opts.channelId}): ${mvErr?.message || mvErr}`);
      }
    }

    this.sessions.set(opts.botId, session);
    return { clid: session.clid || 'client', identityString: exportedIdentity };
  }

  public async sendPrivateMessage(botId: string, targetClid: string, message: string): Promise<boolean> {
    if (!targetClid) return false;
    const session = this.sessions.get(botId);
    if (session && session.connected) {
      try {
        await sendTextMessage(session.client, 1, BigInt(targetClid), message);
        return true;
      } catch {
        // Fallback to ServerQuery
      }
    }
    return teaSpeak.sendTextMessage(1, targetClid, message, true).catch(() => false);
  }

  public async sendChannelMessage(botId: string, message: string): Promise<boolean> {
    const session = this.sessions.get(botId);
    if (session && session.connected) {
      try {
        await sendTextMessage(session.client, 2, 0n, message);
        return true;
      } catch {
        // Ignore
      }
    }
    return false;
  }

  public async sendPrivateMessageFromAnyBot(targetClid: string, message: string): Promise<boolean> {
    if (!targetClid) return false;
    for (const session of this.sessions.values()) {
      if (!session.connected) continue;
      try {
        await sendTextMessage(session.client, 1, BigInt(targetClid), message);
        return true;
      } catch {
        // Try next connected bot
      }
    }
    return false;
  }

  public async isClientRankedOrAllowed(
    botId: string,
    invokerId: string,
    allowedGroupIds?: string[]
  ): Promise<boolean> {
    if (!invokerId) return false;
    let groups: string[] = [];
    const extractGroups = (raw: any): string[] => {
      if (!raw) return [];
      if (Array.isArray(raw)) return raw.map((g) => String(g).trim()).filter(Boolean);
      return String(raw).split(',').map((g) => g.trim()).filter(Boolean);
    };

    const session = this.sessions.get(botId);
    if (session && session.connected) {
      try {
        const info: any = await getClientInfo(session.client, Number(invokerId));
        groups = extractGroups(
          info?.client_servergroups ??
            info?.servergroups ??
            info?.clientServergroups ??
            info?.serverGroups
        );
      } catch {
        // Fallback to ServerQuery
      }
    }
    if (groups.length === 0) {
      const sqInfo = await teaSpeak.getClientInfo(invokerId).catch(() => null);
      groups = extractGroups(sqInfo?.client_servergroups);
    }
    if (groups.length === 0) return false;

    const allowed = (allowedGroupIds || []).map((g) => String(g).trim()).filter(Boolean);
    if (allowed.length > 0) {
      return groups.some((g) => allowed.includes(g));
    }
    // Default: any server group other than Guest (8 / 0)
    return groups.some((g) => g !== '8' && g !== '0');
  }

  public async disconnectBotClient(botId: string): Promise<void> {
    const session = this.sessions.get(botId);
    if (!session) return;
    this.stopAudio(botId);
    session.connected = false;
    this.sessions.delete(botId);
    await session.client.disconnect().catch(() => {});
  }

  public async updateNickname(botId: string, nickname: string): Promise<void> {
    const session = this.sessions.get(botId);
    if (!session || !session.connected) return;
    const safeNick = nickname.slice(0, 30);
    await session.client
      .execCommand(`clientupdate client_nickname=${escapeTS(safeNick)}`)
      .catch(() => {});
  }

  public async resolveStreamUrl(url: string, useYtDlp = true): Promise<string> {
    const streamMatch = url.match(/\/api\/music\/stream\/([^/?#]+)/i);
    if (streamMatch) {
      const localPath = path.join(audioDir, path.basename(decodeURIComponent(streamMatch[1])));
      if (fs.existsSync(localPath)) {
        return localPath;
      }
    }

    const isYt =
      useYtDlp &&
      /youtube\.com|youtu\.be|soundcloud\.com|twitch\.tv|spotify\.com/i.test(url);
    if (!isYt) return url;

    const cookieFile = path.join(path.dirname(config.dbPath), 'yt-cookies.txt');
    const ytArgs = ['-f', 'bestaudio/best', '-g', '--no-playlist'];
    if (fs.existsSync(cookieFile)) {
      ytArgs.push('--cookies', cookieFile);
    }
    ytArgs.push(url);
    const { stdout } = await execFileAsync('yt-dlp', ytArgs, { timeout: 25000 });
    const resolved = stdout
      .trim()
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)[0];
    return resolved || url;
  }

  public setVolume(botId: string, volume: number): void {
    const session = this.sessions.get(botId);
    if (!session) return;
    session.volume = Math.max(0, Math.min(100, Number(volume) || 0));
  }

  public getPlayedSeconds(botId: string): number {
    const session = this.sessions.get(botId);
    return Math.floor((session?.playedMs || 0) / 1000);
  }

  public async playUrl(opts: {
    botId: string;
    url: string;
    volume?: number;
    quality?: 'low' | 'medium' | 'high' | 'studio';
    useYtDlp?: boolean;
    eq?: AudioEqOptions;
    seekSec?: number;
    prebufferFrames?: number;
    onTrackEnd?: () => void;
  }): Promise<void> {
    const session = this.sessions.get(opts.botId);
    if (!session || !session.connected) {
      throw new Error('Bot is not connected to the server yet.');
    }

    this.stopAudio(opts.botId);

    const streamUrl = await this.resolveStreamUrl(opts.url, opts.useYtDlp !== false);
    const vol = Math.max(0, Math.min(100, opts.volume ?? session.volume ?? 50));
    const quality = opts.quality || session.quality || 'high';
    const bitrateMap = { low: '64k', medium: '96k', high: '128k', studio: '192k' };
    const bitrate = bitrateMap[quality] || '128k';

    session.volume = vol;
    session.quality = quality;
    session.currentUrl = opts.url;
    session.paused = false;
    session.manualStop = false;
    session.playedMs = Math.max(0, Math.floor((opts.seekSec || 0) * 1000));
    session.prebufferFrames = Math.max(4, Math.min(25, opts.prebufferFrames || 8));
    session.onTrackEnd = opts.onTrackEnd;

    const filterChain = buildAudioFilterChain(opts.eq);
    const isHttp = /^https?:\/\//i.test(streamUrl);
    const seekArgs = opts.seekSec && opts.seekSec > 0 ? ['-ss', String(Math.floor(opts.seekSec))] : [];

    // Stage 1: Decode & apply EQ/loudnorm to raw 48kHz stereo PCM s16le
    const decArgs = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-fflags',
      '+discardcorrupt+genpts',
      '-probesize',
      '128k',
      '-analyzeduration',
      '1000000',
      ...(isHttp
        ? ['-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5']
        : []),
      ...seekArgs,
      '-i',
      streamUrl,
      '-vn',
      '-af',
      filterChain,
      '-f',
      's16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      'pipe:1',
    ];

    // Stage 2: Encode scaled PCM to low-latency Ogg/Opus 20ms frames
    const encArgs = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      's16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-i',
      'pipe:0',
      '-c:a',
      'libopus',
      '-b:a',
      bitrate,
      '-vbr',
      'on',
      '-compression_level',
      '5',
      '-packet_loss',
      '5',
      '-frame_duration',
      '20',
      '-application',
      'audio',
      '-flush_packets',
      '1',
      '-f',
      'ogg',
      'pipe:1',
    ];

    const decoder = spawn('ffmpeg', decArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    const encoder = spawn('ffmpeg', encArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
    session.decoderProc = decoder;
    session.encoderProc = encoder;

    let pcmLeftover: Buffer | null = null;
    decoder.stdout?.on('data', (chunk: Buffer) => {
      if (session.manualStop || session.encoderProc !== encoder || !encoder.stdin.writable) return;
      const buf = pcmLeftover ? Buffer.concat([pcmLeftover, chunk]) : chunk;
      const evenLen = buf.length - (buf.length % 2);
      pcmLeftover = evenLen < buf.length ? buf.subarray(evenLen) : null;
      if (evenLen === 0) return;

      const scaled = scalePcmVolume(buf.subarray(0, evenLen), session.volume);
      const ok = encoder.stdin.write(scaled);
      if ((!ok || session.frameQueue.length >= 120) && decoder.stdout && !decoder.stdout.isPaused()) {
        decoder.stdout.pause();
      }
    });

    encoder.stdin?.on('drain', () => {
      if (
        !session.paused &&
        session.frameQueue.length < 60 &&
        decoder.stdout &&
        decoder.stdout.isPaused()
      ) {
        decoder.stdout.resume();
      }
    });

    encoder.stdin?.on('error', () => {
      // Ignore EPIPE when stopped
    });

    decoder.on('close', () => {
      if (session.decoderProc === decoder) {
        session.decoderProc = null;
      }
      try {
        if (encoder.stdin.writable) encoder.stdin.end();
      } catch {
        // Ignore
      }
    });

    const demuxer = new OggOpusDemuxer();
    encoder.stdout?.on('data', (chunk: Buffer) => {
      demuxer.push(chunk, (packet) => {
        session.frameQueue.push(packet);
      });
      if (session.frameQueue.length >= 120 && decoder.stdout && !decoder.stdout.isPaused()) {
        decoder.stdout.pause();
      }
    });

    encoder.on('close', (code) => {
      if (session.encoderProc === encoder) {
        session.encoderProc = null;
      }
      if (!session.manualStop && (code === 0 || session.frameQueue.length > 0)) {
        const checkDone = setInterval(() => {
          if (session.manualStop) {
            clearInterval(checkDone);
            return;
          }
          if (!session.paused && session.frameQueue.length === 0) {
            clearInterval(checkDone);
            session.onTrackEnd?.();
          }
        }, 100);
      }
    });

    // High-precision monotonic 20ms pacer with configurable jitter pre-buffer
    session.pacerActive = true;
    const FRAME_NS = 20_000_000n;
    let startedPlayback = false;
    let nextTickNs = process.hrtime.bigint() + FRAME_NS;

    const pump = () => {
      if (!session.pacerActive || !session.connected || session.manualStop) return;

      if (!session.paused) {
        if (!startedPlayback) {
          if (session.frameQueue.length >= session.prebufferFrames || !session.encoderProc) {
            startedPlayback = true;
            nextTickNs = process.hrtime.bigint() + FRAME_NS;
          }
        }
        if (startedPlayback) {
          const frame = session.frameQueue.shift();
          if (frame) {
            session.playedMs += 20;
            try {
              session.client.sendVoice(frame, 5);
            } catch {
              // Ignore transient UDP send error
            }
          }
          if (
            decoder.stdout &&
            decoder.stdout.isPaused() &&
            session.frameQueue.length < 60
          ) {
            decoder.stdout.resume();
          }
        }
      } else {
        nextTickNs = process.hrtime.bigint() + FRAME_NS;
      }

      const nowNs = process.hrtime.bigint();
      nextTickNs += FRAME_NS;
      if (nextTickNs < nowNs - 100_000_000n) {
        nextTickNs = nowNs + FRAME_NS;
      }
      const delayMs = Math.max(1, Number((nextTickNs - nowNs) / 1_000_000n));
      session.senderTimer = setTimeout(pump, delayMs);
    };

    session.senderTimer = setTimeout(pump, 20);
  }

  public pauseAudio(botId: string): void {
    const session = this.sessions.get(botId);
    if (!session) return;
    session.paused = true;
    try {
      if (session.decoderProc?.stdout && !session.decoderProc.stdout.isPaused()) {
        session.decoderProc.stdout.pause();
      }
    } catch {
      // Ignore
    }
  }

  public resumeAudio(botId: string): boolean {
    const session = this.sessions.get(botId);
    if (!session) return false;
    session.paused = false;
    if (session.frameQueue.length === 0 && !session.decoderProc && !session.encoderProc) {
      return false;
    }
    try {
      if (session.decoderProc?.stdout && session.decoderProc.stdout.isPaused()) {
        session.decoderProc.stdout.resume();
      }
    } catch {
      // Ignore
    }
    return true;
  }

  public stopAudio(botId: string): void {
    const session = this.sessions.get(botId);
    if (!session) return;
    session.manualStop = true;
    session.paused = false;
    session.pacerActive = false;
    if (session.senderTimer) {
      clearTimeout(session.senderTimer);
      session.senderTimer = null;
    }
    if (session.decoderProc) {
      try {
        session.decoderProc.kill('SIGKILL');
      } catch {
        // Ignore
      }
      session.decoderProc = null;
    }
    if (session.encoderProc) {
      try {
        session.encoderProc.kill('SIGKILL');
      } catch {
        // Ignore
      }
      session.encoderProc = null;
    }
    session.frameQueue = [];
    session.playedMs = 0;
  }
}

export const voiceClientManager = new VoiceClientManager();
