import { Injectable } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../../config/config.module';
import { ProviderError } from '../../common/errors';
import type { ObjectStoragePort, PutObjectRequest } from './object-storage.port';

/**
 * S3-compatible storage (SRS §3.2): LocalStack in development, a managed bucket
 * in production. Nothing outside this file knows which.
 *
 * Failures surface as `ProviderError`, so a storage outage reads as "try again"
 * to the student and never as a half-saved resume (SRS §7).
 */
@Injectable()
export class S3ObjectStorage implements ObjectStoragePort {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor() {
    const config = env();
    this.bucket = config.S3_BUCKET;
    this.client = new S3Client({
      endpoint: config.S3_ENDPOINT,
      region: config.S3_REGION,
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: config.S3_ACCESS_KEY_ID,
        secretAccessKey: config.S3_SECRET_ACCESS_KEY,
      },
    });
  }

  async put(request: PutObjectRequest): Promise<{ key: string; sizeBytes: number }> {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: request.key,
          Body: request.body,
          ContentType: request.contentType,
          Metadata: request.metadata ? { ...request.metadata } : undefined,
        }),
      );
      return { key: request.key, sizeBytes: request.body.length };
    } catch {
      throw new ProviderError('storage', 'Could not store that file. Try again in a moment.');
    }
  }

  async get(key: string): Promise<{ body: Buffer; contentType: string }> {
    try {
      const result = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      const bytes = await result.Body?.transformToByteArray();
      if (!bytes) throw new Error('empty body');
      return {
        body: Buffer.from(bytes),
        contentType: result.ContentType ?? 'application/octet-stream',
      };
    } catch {
      throw new ProviderError('storage', 'Could not read that file. Try again in a moment.');
    }
  }

  signedUrl(key: string, expiresInSeconds: number): Promise<string> {
    // Minutes, not days: a link to a resume that outlives the session is a
    // link someone can forward.
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn: Math.min(expiresInSeconds, 15 * 60),
    });
  }

  async delete(key: string): Promise<void> {
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch {
      throw new ProviderError('storage', 'Could not remove that file. Try again in a moment.');
    }
  }

  async isReachable(): Promise<boolean> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      return true;
    } catch {
      return false;
    }
  }
}
