import {
  S3Client, CreateMultipartUploadCommand, UploadPartCommand, ListPartsCommand, CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand, PutBucketCorsCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Config } from './config.js';

export const PART_SIZE = 8 * 1024 * 1024;

export function createStorage(storage: NonNullable<Config['objectStorage']>) {
  const s3 = new S3Client({
    region: storage.region, endpoint: storage.endpoint, forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: { accessKeyId: storage.accessKeyId, secretAccessKey: storage.secretAccessKey },
  });
  const Bucket = storage.bucket;
  return {
    async configureCors(origin: string) {
      await s3.send(new PutBucketCorsCommand({
        Bucket,
        CORSConfiguration: {
          CORSRules: [{
            AllowedOrigins: [origin],
            AllowedMethods: ['GET', 'PUT', 'POST', 'DELETE', 'HEAD'],
            AllowedHeaders: ['*'],
            ExposeHeaders: ['ETag', 'Location'],
            MaxAgeSeconds: 3000,
          }],
        },
      }));
    },
    origin: new URL(storage.endpoint).origin,
    async create(Key: string, ContentType: string) {
      return (await s3.send(new CreateMultipartUploadCommand({ Bucket, Key, ContentType }))).UploadId!;
    },
    partUrl: (Key: string, UploadId: string, PartNumber: number, ContentLength: number) =>
      getSignedUrl(s3, new UploadPartCommand({ Bucket, Key, UploadId, PartNumber, ContentLength }), {
        expiresIn: 900, signableHeaders: new Set(['content-length']),
      }),
    async parts(Key: string, UploadId: string) {
      const out: { n: number; etag: string; size: number }[] = [];
      let PartNumberMarker: string | undefined;
      do {
        const r = await s3.send(new ListPartsCommand({ Bucket, Key, UploadId, PartNumberMarker }));
        for (const p of r.Parts || []) out.push({ n: p.PartNumber!, etag: p.ETag!, size: p.Size! });
        PartNumberMarker = r.IsTruncated ? String(r.NextPartNumberMarker) : undefined;
      } while (PartNumberMarker);
      return out;
    },
    async complete(Key: string, UploadId: string, parts: { n: number; etag: string }[]) {
      await s3.send(new CompleteMultipartUploadCommand({ Bucket, Key, UploadId, MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.n, ETag: p.etag })) } }));
    },
    async abort(Key: string, UploadId: string) { await s3.send(new AbortMultipartUploadCommand({ Bucket, Key, UploadId })); },
    async size(Key: string) { return (await s3.send(new HeadObjectCommand({ Bucket, Key }))).ContentLength!; },
    async range(Key: string, from: number, to: number) {
      const r = await s3.send(new GetObjectCommand({ Bucket, Key, Range: 'bytes=' + from + '-' + to }));
      return Buffer.from(await r.Body!.transformToByteArray());
    },
    async remove(Key: string) { await s3.send(new DeleteObjectCommand({ Bucket, Key })); },
    downloadUrl: (Key: string, filename: string, mime: string, inline: boolean) =>
      getSignedUrl(s3, new GetObjectCommand({
        Bucket, Key, ResponseContentType: mime,
        ResponseContentDisposition: (inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(filename).replace(/['()*]/g, '_'),
      }), { expiresIn: 600 }),
  };
}
export type Storage = ReturnType<typeof createStorage>;
