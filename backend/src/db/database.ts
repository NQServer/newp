import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { config } from '../config';

const dbDir = path.dirname(config.dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const audioDir = path.join(dbDir, 'audio');
if (!fs.existsSync(audioDir)) {
  fs.mkdirSync(audioDir, { recursive: true });
}

export const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function getCipherKey(): Buffer {
  return crypto.createHash('sha256').update(config.encryptionKey).digest();
}

export function encryptSecret(plain: string): string {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getCipherKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(cipherText: string): string {
  if (!cipherText || !cipherText.includes(':')) return cipherText || '';
  try {
    const [ivHex, tagHex, dataHex] = cipherText.split(':');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getCipherKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS server_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'hybrid',
      host TEXT NOT NULL DEFAULT '',
      voice_port INTEGER NOT NULL DEFAULT 9987,
      sid INTEGER NOT NULL DEFAULT 1,
      query_port INTEGER NOT NULL DEFAULT 10101,
      query_user TEXT NOT NULL DEFAULT 'serveradmin',
      query_pass_enc TEXT NOT NULL DEFAULT '',
      bot_nickname TEXT NOT NULL DEFAULT 'Jacob',
      privilege_token_enc TEXT NOT NULL DEFAULT '',
      webquery_url TEXT NOT NULL DEFAULT '',
      api_key_enc TEXT NOT NULL DEFAULT '',
      allow_self_signed INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS bots (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'stopped',
      config_json TEXT NOT NULL DEFAULT '{}',
      last_run DATETIME,
      last_error TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS playlists (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      loop INTEGER NOT NULL DEFAULT 1,
      shuffle INTEGER NOT NULL DEFAULT 0,
      is_autodj_default INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS playlist_tracks (
      id TEXT PRIMARY KEY,
      playlist_id TEXT NOT NULL,
      title TEXT NOT NULL,
      artist TEXT DEFAULT '',
      url TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'youtube',
      duration_sec INTEGER DEFAULT 0,
      position INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS radio_stations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      genre TEXT DEFAULT 'Pop / Hits',
      url TEXT NOT NULL,
      bitrate TEXT DEFAULT '128kbps',
      country TEXT DEFAULT 'Global',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS audio_files (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'audio/mpeg',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS panel_api_keys (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      key_hash TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'manage',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_used_at DATETIME
    );

    CREATE TABLE IF NOT EXISTS temp_channels (
      cid TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      owner_cldbid TEXT DEFAULT '',
      owner_name TEXT DEFAULT '',
      channel_name TEXT DEFAULT '',
      empty_since_ms INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS bot_identities (
      bot_id TEXT PRIMARY KEY,
      identity_string TEXT NOT NULL,
      uid TEXT DEFAULT '',
      security_level INTEGER NOT NULL DEFAULT 8,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS temp_music_bots (
      bot_id TEXT PRIMARY KEY,
      flow_id TEXT NOT NULL,
      owner_cldbid TEXT DEFAULT '',
      owner_uid TEXT DEFAULT '',
      owner_name TEXT DEFAULT '',
      role_sgid TEXT DEFAULT '',
      expires_at_ms INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS bot_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bot_id TEXT,
      level TEXT NOT NULL DEFAULT 'info',
      message TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const cols = db.prepare('PRAGMA table_info(server_profiles)').all() as { name: string }[];
  const colNames = new Set(cols.map((c) => c.name));
  if (!colNames.has('voice_port')) {
    db.exec("ALTER TABLE server_profiles ADD COLUMN voice_port INTEGER NOT NULL DEFAULT 9987");
  }
  if (!colNames.has('bot_nickname')) {
    db.exec("ALTER TABLE server_profiles ADD COLUMN bot_nickname TEXT NOT NULL DEFAULT 'Jacob'");
  }
  if (!colNames.has('privilege_token_enc')) {
    db.exec("ALTER TABLE server_profiles ADD COLUMN privilege_token_enc TEXT NOT NULL DEFAULT ''");
  }

  const plCols = db.prepare('PRAGMA table_info(playlists)').all() as { name: string }[];
  if (!plCols.some((c) => c.name === 'owner_bot_id')) {
    db.exec("ALTER TABLE playlists ADD COLUMN owner_bot_id TEXT NOT NULL DEFAULT ''");
  }
  const audCols = db.prepare('PRAGMA table_info(audio_files)').all() as { name: string }[];
  if (!audCols.some((c) => c.name === 'owner_bot_id')) {
    db.exec("ALTER TABLE audio_files ADD COLUMN owner_bot_id TEXT NOT NULL DEFAULT ''");
  }

  const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (userCount.count === 0) {
    const hash = bcrypt.hashSync(config.adminPassword, 10);
    db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)').run(
      config.adminUsername,
      hash,
      'admin'
    );
  }

  const profileCount = db.prepare('SELECT COUNT(*) as count FROM server_profiles').get() as { count: number };
  if (profileCount.count === 0) {
    db.prepare(`
      INSERT INTO server_profiles (
        name, mode, host, voice_port, sid, query_port, query_user, query_pass_enc,
        bot_nickname, privilege_token_enc, webquery_url, api_key_enc, allow_self_signed, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(
      'Primary TeaSpeak Server',
      config.defaultTeaSpeak.mode,
      config.defaultTeaSpeak.host,
      9987,
      config.defaultTeaSpeak.sid,
      config.defaultTeaSpeak.queryPort,
      config.defaultTeaSpeak.queryUser,
      encryptSecret(config.defaultTeaSpeak.queryPass),
      'Jacob',
      '',
      config.defaultTeaSpeak.webQueryUrl,
      encryptSecret(config.defaultTeaSpeak.apiKey),
      config.defaultTeaSpeak.allowSelfSigned ? 1 : 0
    );
  }

  const playlistCount = db.prepare('SELECT COUNT(*) as count FROM playlists').get() as { count: number };
  if (playlistCount.count === 0) {
    const plId = 'pl_autodj_default';
    db.prepare(`
      INSERT INTO playlists (id, name, description, loop, shuffle, is_autodj_default)
      VALUES (?, ?, ?, 1, 1, 1)
    `).run(plId, 'Auto-DJ LoFi & Radio Mix', 'Default fallback playlist for TeaSpeak Auto-DJ');

    db.prepare(`
      INSERT INTO playlist_tracks (id, playlist_id, title, artist, url, source_type, duration_sec, position)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'trk_default_1',
      plId,
      'I Love Radio (Live Stream)',
      'I Love Radio',
      'http://stream01.iloveradio.de/iloveradio1.mp3',
      'radio',
      0,
      0
    );
  }

  const radioCount = db.prepare('SELECT COUNT(*) as count FROM radio_stations').get() as { count: number };
  if (radioCount.count === 0) {
    const insertRadio = db.prepare(
      'INSERT INTO radio_stations (id, name, genre, url, bitrate, country) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insertRadio.run('rad_1', 'I Love Radio', 'Pop / Top 40', 'http://stream01.iloveradio.de/iloveradio1.mp3', '192kbps', 'DE');
    insertRadio.run('rad_2', 'Lofi Girl / Chillhop', 'Lo-Fi / Chill', 'http://stream.zeno.fm/0r0xa792kwzuv', '128kbps', 'Global');
    insertRadio.run('rad_3', 'Dance / Club Hits', 'EDM / Club', 'http://stream01.iloveradio.de/iloveradio2.mp3', '192kbps', 'DE');
    insertRadio.run('rad_4', 'Persian Chill Radio', 'Persian / Pop', 'http://stream.zeno.fm/f3wvbbqmdg8uv', '128kbps', 'IR');
  }
}
