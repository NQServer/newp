import net from 'net';
import { EventEmitter } from 'events';
import { TeaSpeakQueryResponse } from './types';

export function escapeTS(str: string): string {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/\//g, '\\/')
    .replace(/ /g, '\\s')
    .replace(/\|/g, '\\p')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
}

export function unescapeTS(str: string): string {
  return String(str)
    .replace(/\\s/g, ' ')
    .replace(/\\p/g, '|')
    .replace(/\\\//g, '/')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\\/g, '\\');
}

export function parseQueryLine(line: string): Record<string, string>[] {
  if (!line || !line.trim()) return [];
  return line.split('|').map((item) => {
    const obj: Record<string, string> = {};
    const parts = item.trim().split(' ');
    for (const part of parts) {
      if (!part) continue;
      const eqIdx = part.indexOf('=');
      if (eqIdx === -1) {
        obj[part] = '';
      } else {
        const key = part.slice(0, eqIdx);
        const val = unescapeTS(part.slice(eqIdx + 1));
        obj[key] = val;
      }
    }
    return obj;
  });
}

export function normalizeHostAndPort(rawHost: string, fallbackVoicePort = 9987): {
  host: string;
  parsedVoicePort: number;
} {
  let clean = (rawHost || '').trim();
  clean = clean.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  const colonIdx = clean.lastIndexOf(':');
  if (colonIdx > 0 && !clean.includes(']')) {
    const hostPart = clean.slice(0, colonIdx);
    const portPart = parseInt(clean.slice(colonIdx + 1), 10);
    if (!Number.isNaN(portPart) && portPart > 0) {
      return { host: hostPart, parsedVoicePort: portPart };
    }
  }
  return { host: clean, parsedVoicePort: fallbackVoicePort };
}

interface PendingCommand {
  command: string;
  resolve: (res: TeaSpeakQueryResponse) => void;
  reject: (err: Error) => void;
  lines: string[];
  timer: NodeJS.Timeout;
}

export class TeaSpeakQueryClient extends EventEmitter {
  private socket: net.Socket | null = null;
  private buffer = '';
  private queue: PendingCommand[] = [];
  private activeCmd: PendingCommand | null = null;
  private connected = false;
  private keepaliveTimer: NodeJS.Timeout | null = null;
  private bannerSeen = false;
  private cleanHost: string;
  private effectiveVoicePort: number;

  constructor(
    host: string,
    private port: number,
    private username: string,
    private password: string,
    private sid: number,
    voicePort = 9987,
    private botNickname = 'Jacob',
    private privilegeToken = ''
  ) {
    super();
    const norm = normalizeHostAndPort(host, voicePort);
    this.cleanHost = norm.host;
    this.effectiveVoicePort = voicePort && voicePort !== 9987 ? voicePort : norm.parsedVoicePort;
  }

  public isConnected(): boolean {
    return this.connected && this.socket !== null && !this.socket.destroyed;
  }

  public async connect(): Promise<void> {
    if (this.isConnected()) return;
    this.disconnect();

    if (!this.cleanHost) {
      throw new Error('TeaSpeak ServerQuery host is empty');
    }

    await new Promise<void>((resolve, reject) => {
      const socket = new net.Socket();
      this.socket = socket;
      this.buffer = '';
      this.bannerSeen = false;
      let settled = false;

      const connectTimeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          socket.destroy();
          reject(new Error(`ServerQuery connection timeout (${this.cleanHost}:${this.port})`));
        }
      }, 10000);

      socket.on('data', (chunk) => {
        this.buffer += chunk.toString('utf8');
        this.processBuffer();
      });

      socket.on('error', (err) => {
        clearTimeout(connectTimeout);
        this.connected = false;
        if (!settled) {
          settled = true;
          reject(err);
        } else {
          this.emit('error', err);
        }
      });

      socket.on('close', () => {
        this.connected = false;
        this.stopKeepalive();
        if (this.activeCmd) {
          clearTimeout(this.activeCmd.timer);
          this.activeCmd.reject(new Error('ServerQuery connection closed'));
          this.activeCmd = null;
        }
        this.emit('close');
      });

      socket.connect(this.port, this.cleanHost, () => {
        clearTimeout(connectTimeout);
        this.connected = true;
        setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve();
          }
        }, 250);
      });
    });

    if (this.username && this.password) {
      const loginRes = await this.execute(
        `login ${escapeTS(this.username)} ${escapeTS(this.password)}`
      );
      if (!loginRes.ok) {
        throw new Error(`ServerQuery login failed: ${loginRes.message} (code ${loginRes.code})`);
      }
    }

    // Select virtual server by voice port first if specified, else by sid
    let selected = false;
    if (this.effectiveVoicePort > 0) {
      const portRes = await this.execute(`use port=${this.effectiveVoicePort}`).catch(() => null);
      if (portRes?.ok) selected = true;
    }
    if (!selected && this.sid > 0) {
      const useRes = await this.execute(`use sid=${this.sid}`);
      if (!useRes.ok) {
        throw new Error(`ServerQuery use sid=${this.sid} failed: ${useRes.message}`);
      }
    }

    // Apply bot nickname (e.g. Jacob)
    if (this.botNickname) {
      await this.execute(`clientupdate client_nickname=${escapeTS(this.botNickname)}`).catch(() => {});
    }

    // Apply Server Group / Privilege Key token if configured
    if (this.privilegeToken) {
      await this.execute(`tokenuse token=${escapeTS(this.privilegeToken)}`).catch(() => {});
    }

    // Register for TeaSpeak real-time notifications
    await this.execute('servernotifyregister event=server').catch(() => {});
    await this.execute('servernotifyregister event=channel id=0').catch(() => {});
    await this.execute('servernotifyregister event=textserver').catch(() => {});
    await this.execute('servernotifyregister event=textchannel').catch(() => {});
    await this.execute('servernotifyregister event=textprivate').catch(() => {});

    this.startKeepalive();
  }

  public disconnect(): void {
    this.stopKeepalive();
    this.connected = false;
    while (this.queue.length > 0) {
      const item = this.queue.shift();
      if (item) {
        clearTimeout(item.timer);
        item.reject(new Error('Disconnected'));
      }
    }
    if (this.activeCmd) {
      clearTimeout(this.activeCmd.timer);
      this.activeCmd = null;
    }
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.destroy();
      this.socket = null;
    }
  }

  private startKeepalive(): void {
    this.stopKeepalive();
    this.keepaliveTimer = setInterval(() => {
      if (this.isConnected() && !this.activeCmd) {
        this.execute('whoami').catch(() => {});
      }
    }, 45000);
  }

  private stopKeepalive(): void {
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
  }

  public execute(command: string): Promise<TeaSpeakQueryResponse> {
    return new Promise((resolve, reject) => {
      if (!this.isConnected()) {
        return reject(new Error('Not connected to TeaSpeak ServerQuery'));
      }
      const timer = setTimeout(() => {
        if (this.activeCmd?.command === command) {
          this.activeCmd = null;
          this.drainQueue();
        }
        reject(new Error(`ServerQuery command timeout: ${command.split(' ')[0]}`));
      }, 12000);

      this.queue.push({ command, resolve, reject, lines: [], timer });
      this.drainQueue();
    });
  }

  private drainQueue(): void {
    if (this.activeCmd || this.queue.length === 0 || !this.socket) return;
    const next = this.queue.shift()!;
    this.activeCmd = next;
    this.socket.write(`${next.command}\n`);
  }

  private processBuffer(): void {
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() || '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      if (!this.bannerSeen && (line === 'TS3' || line.startsWith('TeaSpeak') || line.startsWith('Welcome to the'))) {
        if (line.startsWith('Welcome')) this.bannerSeen = true;
        continue;
      }

      if (line.startsWith('notify')) {
        const spaceIdx = line.indexOf(' ');
        const eventName = spaceIdx === -1 ? line : line.slice(0, spaceIdx);
        const payload = spaceIdx === -1 ? [] : parseQueryLine(line.slice(spaceIdx + 1));
        this.emit('notify', { event: eventName, data: payload[0] || {} });
        this.emit(eventName, payload[0] || {});
        continue;
      }

      if (line.startsWith('error ')) {
        if (this.activeCmd) {
          const cmd = this.activeCmd;
          this.activeCmd = null;
          clearTimeout(cmd.timer);

          const parsedErr = parseQueryLine(line.slice(6))[0] || {};
          const code = parseInt(parsedErr.id || '0', 10);
          const message = parsedErr.msg || 'ok';
          const data = cmd.lines.flatMap((l) => parseQueryLine(l));

          cmd.resolve({
            ok: code === 0,
            code,
            message,
            data,
          });
          this.drainQueue();
        }
        continue;
      }

      if (this.activeCmd) {
        this.activeCmd.lines.push(line);
      }
    }
  }
}
