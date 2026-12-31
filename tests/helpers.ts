import { S3Client, CreateBucketCommand } from '@aws-sdk/client-s3';
import { createPool, migrate } from '../server/db.js';
import { loadConfig } from '../server/config.js';
import { buildApp } from '../server/app.js';

export const S3 = process.env.TEST_S3_ENDPOINT || 'http://127.0.0.1:5055';
export const db_url = () => process.env.TEST_DATABASE_URL || 'postgres://postgres@127.0.0.1:5433/cg_test';
export const SETUP = 'code-de-creation-de-test-123456';

export async function start(port = 0, extra: Record<string, string> = {}) {
  process.env.LOG = 'off';
  const config = loadConfig({
    DATABASE_URL: db_url(), DATABASE_SSL: 'off', OWNER_SETUP_TOKEN: SETUP, R2_ENDPOINT: S3, R2_BUCKET: 'cg-test',
    R2_ACCESS_KEY_ID: 'test', R2_SECRET_ACCESS_KEY: 'test', STORAGE_LIMIT_BYTES: '30000000', MAX_FILE_BYTES: '20000000', ...extra,
  } as NodeJS.ProcessEnv);
  await new S3Client({ region: 'us-east-1', endpoint: S3, forcePathStyle: true, credentials: { accessKeyId: 'test', secretAccessKey: 'test' } })
    .send(new CreateBucketCommand({ Bucket: 'cg-test' })).catch(() => {});
  const db = createPool(config);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await migrate(db);
  const app = await buildApp(db, config);
  await app.listen({ host: '127.0.0.1', port });
  const url = `http://127.0.0.1:${(app.server.address() as any).port}`;
  return { url, db, app, stop: async () => { await app.close(); await db.end(); } };
}
