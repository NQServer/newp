import { EventEmitter } from 'events';
import { db } from '../db/database';
import { teaSpeak } from '../teaspeak/connector';
import { voiceClientManager } from '../teaspeak/voiceClientManager';
import { BotRecord } from '../teaspeak/types';
import { runClockBotTick, ClockBotConfig } from './clockBot';
import { runCountBotTick, CountBotConfig } from './countBot';
import { runAutoDjTick, controlMusicBot, getMusicRuntimeState, checkEmptyAndAutoPauseResume, MusicBotConfig } from './musicBot';
import {
  handleAutomationJoin,
  handleSupportChannelEnter,
  handleTempChannelEnter,
  runAutomationTick,
  AutomationBotConfig,
} from './automationBot';

export class BotEngine extends EventEmitter {
  private timers = new Map<string, NodeJS.Timeout>();

  public init(): void {
    teaSpeak.on('cliententer', (data) => {
      const flows = this.listBots().filter((b) => b.enabled && b.type === 'automation');
      const evt = { ...data, ctid: data.ctid || data.cid };
      for (const b of flows) {
        const cfg = b.config as AutomationBotConfig;
        handleAutomationJoin(b.id, cfg, evt)
          .then((msg) => {
            if (msg) this.log(b.id, 'info', `[${b.name}] ${msg}`);
          })
          .catch((err: any) => this.log(b.id, 'error', `[${b.name}] Welcome error: ${err.message}`));
        handleSupportChannelEnter(cfg, evt)
          .then((msg) => {
            if (msg) this.log(b.id, 'info', `[${b.name}] ${msg}`);
          })
          .catch(() => {});
        handleTempChannelEnter(b.id, cfg, evt)
          .then((msg) => {
            if (msg) this.log(b.id, 'info', `[${b.name}] ${msg}`);
          })
          .catch((err: any) => this.log(b.id, 'error', `[${b.name}] TempChannel error: ${err.message}`));
      }
      this.emit('event', { type: 'cliententer', data });
    });

    teaSpeak.on('clientmove', (data) => {
      const flows = this.listBots().filter((b) => b.enabled && b.type === 'automation');
      for (const b of flows) {
        const cfg = b.config as AutomationBotConfig;
        if (cfg.welcomeEnabled && cfg.welcomeChannelId && String(data.ctid) === String(cfg.welcomeChannelId)) {
          handleAutomationJoin(b.id, cfg, data)
            .then((msg) => {
              if (msg) this.log(b.id, 'info', `[${b.name}] ${msg}`);
            })
            .catch(() => {});
        }
        handleSupportChannelEnter(cfg, data)
          .then((msg) => {
            if (msg) this.log(b.id, 'info', `[${b.name}] ${msg}`);
          })
          .catch(() => {});
        handleTempChannelEnter(b.id, cfg, data)
          .then((msg) => {
            if (msg) this.log(b.id, 'info', `[${b.name}] ${msg}`);
          })
          .catch((err: any) => this.log(b.id, 'error', `[${b.name}] TempChannel error: ${err.message}`));
      }
      for (const mb of this.listBots().filter((b) => b.enabled && b.type === 'music')) {
        checkEmptyAndAutoPauseResume(mb.id, mb.config as MusicBotConfig)
          .then((msg) => { if (msg) this.log(mb.id, 'info', `[${mb.name}] ${msg}`); })
          .catch(() => {});
      }
      this.emit('event', { type: 'clientmove', data });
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
        const target = cfg.teaspeakClientId || cfg.teaspeakBotId || cfg.channelId;
        const inChannel = !(cfg.teaspeakClientId || cfg.teaspeakBotId);

        try {
          if ((cmd === 'play' || cmd === 'yt') && arg) {
            await teaSpeak.sendMusicBotCommand(target, `yt ${arg}`, inChannel);
          } else if (cmd === 'radio' && arg) {
            await controlMusicBot(b.id, cfg, 'radio', { url: arg });
          } else if (cmd === 'skip' || cmd === 'next') {
            await controlMusicBot(b.id, cfg, 'next');
          } else if (cmd === 'prev') {
            await controlMusicBot(b.id, cfg, 'prev');
          } else if (cmd === 'pause') {
            await controlMusicBot(b.id, cfg, 'pause');
          } else if (cmd === 'resume') {
            await controlMusicBot(b.id, cfg, 'resume');
          } else if (cmd === 'stop') {
            await controlMusicBot(b.id, cfg, 'stop');
          } else if ((cmd === 'vol' || cmd === 'volume') && arg) {
            await controlMusicBot(b.id, cfg, 'volume', { volume: parseInt(arg, 10) });
          } else if (cmd === 'mode' && (arg === 'voice' || arg === 'whisper')) {
            await controlMusicBot(b.id, cfg, 'mode', { mode: arg });
          } else if (cmd === 'np') {
            const st = getMusicRuntimeState(b.id, cfg);
            const npText = st.currentTrack ? `🎵 Now Playing: ${st.currentTrack.title}` : '⏹️ Nothing playing';
            if (data.invokerid) {
              await teaSpeak.sendTextMessage(1, data.invokerid, npText).catch(() => {});
            }
          } else if (cmd === 'autodj') {
            await controlMusicBot(b.id, cfg, 'autodj');
          }
        } catch (err: any) {
          this.log(b.id, 'error', `Chat command error: ${err.message}`);
        }
      }
      this.emit('event', { type: 'textmessage', data });
    });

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
        summary = await runAutomationTick(bot.id, bot.config as AutomationBotConfig);
      }

      db.prepare(
        "UPDATE bots SET status = 'running', last_run = CURRENT_TIMESTAMP, last_error = '' WHERE id = ?"
      ).run(bot.id);

      if (summary && !summary.startsWith('Unchanged') && summary !== 'Idle') {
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
    this.log(id, 'info', `Started "${bot.name}"`);

    if (bot.type === 'automation' && (bot.config?.flowType === 'welcome' || bot.config?.welcomeEnabled)) {
      voiceClientManager
        .connectBotClient({
          botId: bot.id,
          nickname: bot.config?.welcomeBotNickname || bot.name || 'Jacob Welcome',
          serverAddress: bot.config?.welcomeServerAddress,
          channelId: bot.config?.welcomeChannelId || '1',
          identityString: bot.config?.identityString,
          onLog: (m) => this.log(bot.id, 'info', `[${bot.name}] ${m}`),
          onDisconnected: (r) => this.log(bot.id, 'warn', `[${bot.name}] Welcome client disconnected: ${r}`),
        })
        .then((res) => {
          const nextCfg = { ...bot.config, identityString: res.identityString, welcomeBotClientId: res.clid, welcomeBotConnected: true };
          db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(JSON.stringify(nextCfg), bot.id);
          this.log(bot.id, 'info', `[${bot.name}] Welcome client connected (clid=${res.clid})`);
        })
        .catch((err: any) => {
          this.log(bot.id, 'error', `[${bot.name}] Welcome client connect error: ${err.message}`);
        });
    }

    if (bot.type === 'music' && !bot.config?.shouldBeConnected) {
      const nextCfg = { ...bot.config, shouldBeConnected: true };
      db.prepare('UPDATE bots SET config_json = ? WHERE id = ?').run(JSON.stringify(nextCfg), bot.id);
      bot.config = nextCfg;
    }

    await this.ensureBotLoop(id, true);
  }

  public async ensureBotLoop(id: string, runImmediate = true): Promise<void> {
    this.stopTimerOnly(id);
    const bot = this.getBot(id);
    if (!bot) return;

    db.prepare("UPDATE bots SET enabled = 1, status = 'running', last_error = '' WHERE id = ?").run(id);
    const defaultSec = bot.type === 'music' ? 5 : 10;
    const intervalSec = Math.max(3, Number(bot.config?.intervalSec || defaultSec));

    if (runImmediate) {
      await this.executeTick(bot);
    }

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
    voiceClientManager.disconnectBotClient(id).catch(() => {});
    db.prepare("UPDATE bots SET enabled = 0, status = 'stopped' WHERE id = ?").run(id);
    this.log(id, 'info', `Stopped ${id}`);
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
