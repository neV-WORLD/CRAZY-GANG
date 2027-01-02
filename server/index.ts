import { loadConfig } from './config.js';
import { createPool, migrate } from './db.js';
import { buildApp } from './app.js';

const config = loadConfig();
const db = createPool(config);
if (config.migrationUrl) {
  const admin = createPool({ ...config, databaseUrl: config.migrationUrl });
  await migrate(admin);
  await admin.end();
} else await migrate(db);
const app = await buildApp(db, config);
await app.listen({ host: '0.0.0.0', port: config.port });
for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, async () => { await app.close(); await db.end(); process.exit(0); });
