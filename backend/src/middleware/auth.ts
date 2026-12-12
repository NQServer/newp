import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { config } from '../config';
import { db } from '../db/database';

export interface AuthRequest extends Request {
  user?: { id: number; username: string; role: string };
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  // 1. Check x-api-key header (Panel API Key)
  const apiKey = req.headers['x-api-key'] as string | undefined;
  if (apiKey) {
    const hash = crypto.createHash('sha256').update(apiKey).digest('hex');
    const keyRow = db
      .prepare('SELECT * FROM panel_api_keys WHERE key_hash = ?')
      .get(hash) as any;

    if (keyRow) {
      db.prepare('UPDATE panel_api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?').run(
        keyRow.id
      );
      req.user = { id: 0, username: `apikey:${keyRow.name}`, role: 'admin' };
      return next();
    }
    return res.status(401).json({ error: 'Invalid x-api-key' });
  }

  // 2. Check JWT Bearer Token
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const token = authHeader.slice(7);
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as {
      id: number;
      username: string;
      role: string;
    };
    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}
