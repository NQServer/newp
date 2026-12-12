import { EventEmitter } from 'events';
import { db } from '../db/database';
import { teaSpeak } from '../teaspeak/connector';
import { BotRecord } from '../teaspeak/types';
import { runClockBotTick, ClockBotConfig } from './clockBot';
import { runCountBotTick, CountBotConfig } from './countBot';
import { runAutoDjTick, controlMusicBot, MusicBotConfig } from './musicBot';
import { handleAutomationJoin, runAutomationTick, AutomationBotConfig } from './automationBot';

export class BotEngine extends EventEmitter {
  private timers = new Map<string, NodeJS.Timeout>();

  public init(): void {
    // Wire TeaSpeak real-time events to running bots
    teaSpeak.on('cliententer', (data) => {
      const bots = this.listBots().filter((b) => b.enabled && b.type === 'automation');
      for (const b of bots) {
        handleAutomationJoin(b.config as AutomationBotConfig, data).catch(() => {});
      }
      this.emit('event', { type: 'cliententer', data });
    });

    teaSpeak.on('textmessage', async (data) => {
      const msg = (data.msg || '').trim();
      if (!msg) return;
      const musicBots = this.listBots().filter((b) => b.enabled && b.type === 'music');
      for (const b of musicBots) {
        const cfg = b.config as MusicBotConfig;
        const prefix = cfg.commandPrefix || '!';
        if (!cfg.chatCommandsEnabled || !msg.startsWith(prefix)) continue;
        const parts = msg.slice(prefix.length).trim().split(/\s+/);
        const cmd = (parts[0] || '').toLowerCase();
        const arg = parts.slice(1).join(' ');

        try {
          if (cmd === 'play' && arg) {
            await teaSpeak.sendMusicBotCommand(cfg.teaspeakBotId || cfg.channelId, `yt ${arg}`, !cfg.teaspeakBotId);
          } else if (cmd === 'radio' && arg) {
            await teaSpeak.sendMusicBotCommand(cfg.teaspeakBotId || cfg.channelId, `radio ${arg}`, !cfg.teaspeakBotId);
          } else if (cmd === 'skip' || cmd === 'next') {
            await controlMusicBot(b.id, cfg, 'next');
          } else if (cmd === 'prev') {
            await controlMusicBot(b.id, cfg, 'prev');
          } else if (cmd === 'pause') {
            await controlMusicBot(b.id, cfg, 'pause');
          } else if (cmd === 'stop') {
            await controlMusicBot(b.id, cfg, 'stop');
          } else if (cmd === 'vol' && arg) {
            await controlMusicBot(b.id, cfg, 'volume', { volume: parseInt(arg, 10) });
          } else if (cmd === 'autodj') {
            await controlMusicBot(b.id, cfg, 'autodj');
          }
        } catch (err: any) {
          this.log(b.id, 'error', `Chat command error: ${err.message}`);
        }
      }
      this.emit('event', { type: 'textmessage', data });
    });

    // Start all enabled bots
    const enabledBots = this.listBots().filter((b) => b.enabled);
    for (const bot of enabledBots) {
      this.startBot(bot.id).catch(() => {});
    }
  }

  public listBots(): BotRecord[] {
    const rows = db.prepare('SELECT * FROM bots ORDER BY created_at DESC').all() as any[];
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      enabled: Boolean(r.enabled),
      status: r.status,
      config: JSON.parse(r.config_json || '{}'),
      last_run: r.last_run,
      last_error: r.last_error || '',
      created_at: r.created_at,
    }));
  }

  public getBot(id: string): BotRecord | null {
    const r = db.prepare('SELECT * FROM bots WHERE id = ?').get(id) as any;
    if (!r) return null;
    return {
      id: r.id,
      name: r.name,
      type: r.type,
      enabled: Boolean(r.enabled),
      status: r.status,
      config: JSON.parse(r.config_json || '{}'),
      last_run: r.last_run,
      last_error: r.last_error || '',
      created_at: r.created_at,
    };
  }

  public log(botId: string | null, level: 'info' | 'warn' | 'error', message: string): void {
    db.prepare('INSERT INTO bot_logs (bot_id, level, message) VALUES (?, ?, ?)').run(
      botId,
      level,
      message
    );
    // Keep last 500 logs
    db.prepare(
      'DELETE FROM bot_logs WHERE id NOT IN (SELECT id FROM bot_logs ORDER BY id DESC LIMIT 500)'
    ).run();
    this.emit('log', { botId, level, message, created_at: new Date().toISOString() });
  }

  public async executeTick(bot: BotRecord): Promise<void> {
    try {
      let summary = '';
      if (bot.type === 'clock') {
        summary = await runClockBotTick(bot.id, bot.config as ClockBotConfig);
      } else if (bot.type === 'count') {
        summary = await runCountBotTick(bot.id, bot.config as CountBotConfig);
      } else if (bot.type === 'music') {
        summary = await runAutoDjTick(bot.id, bot.config as MusicBotConfig);
      } else if (bot.type === 'automation') {
        summary = await runAutomationTick(bot.config as AutomationBotConfig);
      }

      db.prepare(
        "UPDATE bots SET status = 'running', last_run = CURRENT_TIMESTAMP, last_error = '' WHERE id = ?"
      ).run(bot.id);

      if (summary && !summary.startsWith('Unchanged')) {
        this.log(bot.id, 'info', `[${bot.name}] ${summary}`);
      }
      this.emit('bot_update', { id: bot.id, status: 'running', summary });
    } catch (err: any) {
      db.prepare(
        "UPDATE bots SET status = 'error', last_run = CURRENT_TIMESTAMP, last_error = ? WHERE id = ?"
      ).run(err.message, bot.id);
      this.log(bot.id, 'error', `[${bot.name}] ${err.message}`);
      this.emit('bot_update', { id: bot.id, status: 'error', error: err.message });
    }
  }

  public async startBot(id: string): Promise<void> {
    this.stopTimerOnly(id);
    const bot = this.getBot(id);
    if (!bot) throw new Error('Bot not found');

    db.prepare("UPDATE bots SET enabled = 1, status = 'running', last_error = '' WHERE id = ?").run(id);
    this.log(id, 'info', `Started bot "${bot.name}"`);

    const intervalSec = Math.max(5, Number(bot.config?.intervalSec || 15));
    await this.executeTick(bot);

    const timer = setInterval(async () => {
      const fresh = this.getBot(id);
      if (!fresh || !fresh.enabled) {
        this.stopTimerOnly(id);
        return;
      }
      await this.executeTick(fresh);
    }, intervalSec * 1000);

    this.timers.set(id, timer);
  }

  public stopBot(id: string): void {
    this.stopTimerOnly(id);
    db.prepare("UPDATE bots SET enabled = 0, status = 'stopped' WHERE id = ?").run(id);
    this.log(id, 'info', `Stopped bot ${id}`);
    this.emit('bot_update', { id, status: 'stopped' });
  }

  private stopTimerOnly(id: string): void {
    const existing = this.timers.get(id);
    if (existing) {
      clearInterval(existing);
      this.timers.delete(id);
    }
  }
}

export const botEngine = new BotEngine();
