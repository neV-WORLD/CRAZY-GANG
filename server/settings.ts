import type pg from 'pg';
import type { Config } from './config.js';

export function settings(db: pg.Pool, config: Config) {
  return {
    async get() {
      const { rows } = await db.query('SELECT key,value FROM app_settings');
      const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
      return {
        // Les réglages du propriétaire ne dépassent jamais les plafonds du déploiement.
        groupName: (s.groupName ?? 'CRΛZYメGΛNG') as string,
        storageLimit: Math.min(s.storageLimit ?? config.storageHardLimit, config.storageHardLimit),
        maxFileSize: Math.min(s.maxFileSize ?? config.fileHardLimit, config.fileHardLimit),
        messagesPerMinute: (s.messagesPerMinute ?? 120) as number,
        disabledTypes: (s.disabledTypes ?? []) as string[],
        allowNicknameChange: (s.allowNicknameChange ?? true) as boolean,
      };
    },
    set: (key: string, value: unknown) =>
      db.query('INSERT INTO app_settings VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=$2', [key, JSON.stringify(value)]),
  };
}
