const num = (v: string | undefined, d: number) => (v && Number.isFinite(+v) && +v > 0 ? +v : d);
const first = (...values: (string | undefined)[]) => values.find((v) => !!v?.trim())?.trim();

export function loadConfig(env = process.env) {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL manquant');

  // Neon Object Storage speaks S3. The R2 aliases remain for backwards compatibility.
  const endpoint = first(env.AWS_ENDPOINT_URL_S3, env.R2_ENDPOINT);
  const bucket = first(env.NEON_STORAGE_BUCKET, env.S3_BUCKET, env.R2_BUCKET);
  const accessKeyId = first(env.AWS_ACCESS_KEY_ID, env.R2_ACCESS_KEY_ID);
  const secretAccessKey = first(env.AWS_SECRET_ACCESS_KEY, env.R2_SECRET_ACCESS_KEY);
  const objectStorage = endpoint && bucket && accessKeyId && secretAccessKey
    ? { endpoint, bucket, accessKeyId, secretAccessKey, region: first(env.AWS_REGION, env.R2_REGION) || 'auto' }
    : null;

  return {
    databaseUrl: env.DATABASE_URL,
    migrationUrl: env.MIGRATION_DATABASE_URL || '',
    databaseCa: env.DATABASE_CA_CERT || '',
    databaseSsl: env.DATABASE_SSL !== 'off',
    port: num(env.PORT, 3000),
    prod: env.NODE_ENV === 'production',
    appOrigin: (env.APP_ORIGIN || env.RENDER_EXTERNAL_URL || '').replace(/\/$/, ''),
    setupToken: env.OWNER_SETUP_TOKEN || '',
    objectStorage,
    storageHardLimit: num(env.STORAGE_LIMIT_BYTES, 4_000_000_000),
    fileHardLimit: num(env.MAX_FILE_BYTES, 1_000_000_000),
    livekitUrl: env.LIVEKIT_URL || '',
    livekitApiKey: env.LIVEKIT_API_KEY || '',
    livekitApiSecret: env.LIVEKIT_API_SECRET || '',
    vapid: env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
      ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || 'mailto:admin@example.com' }
      : null,
  };
}
export type Config = ReturnType<typeof loadConfig>;
