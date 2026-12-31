const num = (v: string | undefined, d: number) => (v && Number.isFinite(+v) && +v > 0 ? +v : d);
export function loadConfig(env = process.env) {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL manquant');
  const r2 = env.R2_ENDPOINT && env.R2_BUCKET && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY
    ? { endpoint: env.R2_ENDPOINT, bucket: env.R2_BUCKET, accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY }
    : null;
  return {
    databaseUrl: env.DATABASE_URL,
    databaseCa: env.DATABASE_CA_CERT || '',
    databaseSsl: env.DATABASE_SSL !== 'off',
    port: num(env.PORT, 3000),
    prod: env.NODE_ENV === 'production',
    appOrigin: (env.APP_ORIGIN || env.RENDER_EXTERNAL_URL || '').replace(/\/$/, ''),
    setupToken: env.OWNER_SETUP_TOKEN || '',
    r2,
    storageHardLimit: num(env.STORAGE_LIMIT_BYTES, 8e9),
    fileHardLimit: num(env.MAX_FILE_BYTES, 1e9),
    vapid: env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
      ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || 'mailto:admin@example.com' }
      : null,
  };
}
export type Config = ReturnType<typeof loadConfig>;
