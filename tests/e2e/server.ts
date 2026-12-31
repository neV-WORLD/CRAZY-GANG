import { PutBucketCorsCommand, S3Client } from '@aws-sdk/client-s3';
import { start, S3 } from '../helpers.js';

process.env.TEST_DATABASE_URL ||= 'postgres://postgres@127.0.0.1:5433/cg_e2e';
const s = await start(4173);
await new S3Client({ region: 'us-east-1', endpoint: S3, forcePathStyle: true, credentials: { accessKeyId: 'test', secretAccessKey: 'test' } })
  .send(new PutBucketCorsCommand({ Bucket: 'cg-test', CORSConfiguration: { CORSRules: [{ AllowedOrigins: [s.url], AllowedMethods: ['GET', 'PUT', 'HEAD'], AllowedHeaders: ['*'] }] } }));
console.log('E2E prêt', s.url);
