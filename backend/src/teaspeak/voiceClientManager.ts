import { spawn, execFile, ChildProcess } from 'child_process';
import { promisify } from 'util';
import { EventEmitter } from 'events';
import {
  Client,
  generateIdentity,
  identityFromString,
  clientMove,
  listChannels,
} from '@honeybbq/teamspeak-client';
import fs from 'fs';
import path from 'path';
import { config } from '../config';
import { teaSpeak } from './connector';
import { normalizeHostAndPort, escapeTS } from './queryClient';

const execFileAsync = promisify(execFile);

class OggOpusDemuxer {
  private buffer = Buffer.alloc(0);
  private packetParts: Buffer[] = [];
  private headerCount = 0;

  public push(chunk: Buffer, onPacket: (packet: Buffer) => void): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 27) {
      // Sync to "OggS"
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
            // Skip OpusHead and OpusTags header packets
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

export interface VoiceBotSession {
  botId: string;
  client: Client;
  clid: string;
  identityString: string;
  connected: boolean;
  ffmpegProc: ChildProcess | null;
  frameQueue: Buffer[];
  senderTimer: NodeJS.Timeout | null;
  paused: boolean;
  manualStop: boolean;
  volume: number;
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

  public async connectBotClient(opts: {
    botId: string;
    nickname: string;
    channelId?: string;
    channelPassword?: string;
    serverPassword?: string;
    securityLevel?: number;
    identityString?: string;
    onDisconnected?: (reason: string) => void;
    onTextMessage?: (msg: { invokerId: string; invokerName: string; message: string }) => void;
  }): Promise<{ clid: string; identityString: string }> {
    // Disconnect any existing session for this botId first
    await this.disconnectBotClient(opts.botId).catch(() => {});

    const profile = teaSpeak.getActiveProfile();
    if (!profile || !profile.host) {
      throw new Error('آدرس سرور TeaSpeak در تنظیمات وارد نشده است.');
    }

    const norm = normalizeHostAndPort(profile.host, profile.voicePort || 9987);
    const voicePort = profile.voicePort || norm.parsedVoicePort || 9987;
    const address = `${norm.host}:${voicePort}`;

    const secLevel = Math.max(8, Math.min(20, opts.securityLevel || 8));
    let identity = generateIdentity(secLevel);
    if (opts.identityString) {
      try {
        identity = identityFromString(opts.identityString);
      } catch {
        identity = generateIdentity(secLevel);
      }
    }
    const idAny = identity as any;
    const exportedIdentity =
      typeof idAny.exportString === 'function'
        ? idAny.exportString()
        : typeof idAny.toString === 'function'
        ? idAny.toString()
        : '';

    let defaultChannelName: string | undefined;
    if (opts.channelId) {
      const sqChannels = await teaSpeak.getChannelList().catch(() => []);
      const found = sqChannels.find((c) => String(c.cid) === String(opts.channelId));
      if (found) defaultChannelName = found.channel_name;
    }

    const nick = (opts.nickname || 'Jacob Bot').slice(0, 30);
    const client = new Client(identity, address, nick, {
      serverPassword: opts.serverPassword || undefined,
      defaultChannel: defaultChannelName,
      defaultChannelPassword: opts.channelPassword || undefined,
    });

    const session: VoiceBotSession = {
      botId: opts.botId,
      client,
      clid: '',
      identityString: exportedIdentity,
      connected: false,
      ffmpegProc: null,
      frameQueue: [],
      senderTimer: null,
      paused: false,
      manualStop: false,
      volume: 50,
      currentUrl: '',
      quality: 'high',
    };

    client.on('disconnected', (err?: Error) => {
      session.connected = false;
      this.stopAudio(opts.botId);
      this.sessions.delete(opts.botId);
      opts.onDisconnected?.(err?.message || 'Disconnected');
    });

    client.on('textMessage', (msg: any) => {
      if (opts.onTextMessage && msg) {
        opts.onTextMessage({
          invokerId: String(msg.invokerId || msg.invokerid || ''),
          invokerName: String(msg.invokerName || msg.invokername || ''),
          message: String(msg.message || msg.msg || ''),
        });
      }
    });

    await client.connect();
    await client.waitConnected(AbortSignal.timeout(15_000));
    session.connected = true;

    // Resolve own clid via whoami
    try {
      const who: any = await client.execCommandWithResponse('whoami');
      const row = Array.isArray(who) ? who[0] : who?.data?.[0] || who;
      if (row?.client_id || row?.clid) {
        session.clid = String(row.client_id || row.clid);
      }
    } catch {
      // Fallback: leave clid empty if whoami differs
    }

    // Move to target channelId if specified and we have clid
    if (opts.channelId && session.clid) {
      try {
        await clientMove(client, Number(session.clid), BigInt(opts.channelId));
      } catch {
        // Ignore if already in defaultChannel
      }
    } else if (opts.channelId && !defaultChannelName) {
      try {
        const chsRes: any = await listChannels(client);
        const chs: any[] = Array.isArray(chsRes) ? chsRes : chsRes?.channels || [];
        const match = chs.find((c) => String(c.cid) === String(opts.channelId));
        if (match && session.clid) {
          await clientMove(client, Number(session.clid), BigInt(match.cid));
        }
      } catch {
        // Ignore
      }
    }

    this.sessions.set(opts.botId, session);
    return { clid: session.clid || 'client', identityString: exportedIdentity };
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

  public async playUrl(opts: {
    botId: string;
    url: string;
    volume?: number;
    quality?: 'low' | 'medium' | 'high' | 'studio';
    useYtDlp?: boolean;
    onTrackEnd?: () => void;
  }): Promise<void> {
    const session = this.sessions.get(opts.botId);
    if (!session || !session.connected) {
      throw new Error('بات هنوز به سرور متصل نیست. ابتدا دکمه «اتصال به چنل» را بزنید.');
    }

    this.stopAudio(opts.botId);

    const streamUrl = await this.resolveStreamUrl(opts.url, opts.useYtDlp !== false);
    const vol = Math.max(0, Math.min(100, opts.volume ?? session.volume ?? 50));
    const quality = opts.quality || session.quality || 'high';
    const bitrateMap = { low: '48k', medium: '64k', high: '96k', studio: '128k' };
    const bitrate = bitrateMap[quality] || '96k';

    session.volume = vol;
    session.quality = quality;
    session.currentUrl = opts.url;
    session.paused = false;
    session.manualStop = false;
    session.onTrackEnd = opts.onTrackEnd;

    const volFloat = (vol / 100).toFixed(2);
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '5',
      '-i',
      streamUrl,
      '-vn',
      '-c:a',
      'libopus',
      '-b:a',
      bitrate,
      '-ar',
      '48000',
      '-ac',
      '2',
      '-frame_duration',
      '20',
      '-application',
      'audio',
      '-filter:a',
      `volume=${volFloat}`,
      '-f',
      'ogg',
      'pipe:1',
    ];

    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    session.ffmpegProc = proc;

    const demuxer = new OggOpusDemuxer();
    proc.stdout?.on('data', (chunk: Buffer) => {
      demuxer.push(chunk, (packet) => {
        // Keep queue bounded (~4 seconds max buffer = 200 frames)
        if (session.frameQueue.length < 250) {
          session.frameQueue.push(packet);
        }
      });
    });

    proc.on('close', (code) => {
      if (session.ffmpegProc === proc) {
        session.ffmpegProc = null;
      }
      if (!session.manualStop && code === 0) {
        // Wait for remaining queued frames to flush, then trigger onTrackEnd
        const checkDone = setInterval(() => {
          if (session.frameQueue.length === 0 || session.manualStop) {
            clearInterval(checkDone);
            if (!session.manualStop) {
              session.onTrackEnd?.();
            }
          }
        }, 100);
      }
    });

    session.senderTimer = setInterval(() => {
      if (!session.connected || session.paused) return;
      const frame = session.frameQueue.shift();
      if (frame) {
        try {
          session.client.sendVoice(frame, 5);
        } catch {
          // Ignore transient UDP send error
        }
      }
    }, 20);
  }

  public pauseAudio(botId: string): void {
    const session = this.sessions.get(botId);
    if (!session) return;
    session.paused = true;
    try {
      session.ffmpegProc?.kill('SIGSTOP');
    } catch {
      // Ignore if not supported
    }
  }

  public resumeAudio(botId: string): void {
    const session = this.sessions.get(botId);
    if (!session) return;
    session.paused = false;
    try {
      session.ffmpegProc?.kill('SIGCONT');
    } catch {
      // Ignore
    }
  }

  public stopAudio(botId: string): void {
    const session = this.sessions.get(botId);
    if (!session) return;
    session.manualStop = true;
    session.paused = false;
    if (session.senderTimer) {
      clearInterval(session.senderTimer);
      session.senderTimer = null;
    }
    if (session.ffmpegProc) {
      try {
        session.ffmpegProc.kill('SIGKILL');
      } catch {
        // Ignore
      }
      session.ffmpegProc = null;
    }
    session.frameQueue = [];
  }
}

export const voiceClientManager = new VoiceClientManager();
