import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  dbPath: process.env.DB_PATH || path.join(process.cwd(), 'data', 'teamanager.db'),
  jwtSecret: process.env.JWT_SECRET || 'teamanager-dev-jwt-secret-change-in-prod',
  encryptionKey: process.env.ENCRYPTION_KEY || 'teamanager-dev-encryption-key-32c',
  adminUsername: process.env.ADMIN_USERNAME || 'admin',
  adminPassword: process.env.ADMIN_PASSWORD || 'TeaManager@2026',
  defaultTeaSpeak: {
    mode: (process.env.TEASPEAK_MODE || 'hybrid') as 'hybrid' | 'webquery' | 'serverquery',
    host: process.env.TEASPEAK_HOST || '',
    sid: parseInt(process.env.TEASPEAK_SID || '1', 10),
    queryPort: parseInt(process.env.TEASPEAK_QUERY_PORT || '10101', 10),
    queryUser: process.env.TEASPEAK_QUERY_USER || 'serveradmin',
    queryPass: process.env.TEASPEAK_QUERY_PASS || '',
    webQueryUrl: process.env.TEASPEAK_WEBQUERY_URL || '',
    apiKey: process.env.TEASPEAK_API_KEY || '',
    allowSelfSigned: process.env.TS_ALLOW_SELF_SIGNED !== 'false',
  },
};
