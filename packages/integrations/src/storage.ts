import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { AttachmentReader } from './mail-send';

export interface StorageSettings {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

/**
 * Reads stored files for the worker (NFR-014). Read only: the worker never writes, deletes
 * or lists, so a bug here cannot lose a file. Failures are thrown plainly and the caller
 * turns them into a sentence for the student.
 */
export class S3AttachmentReader implements AttachmentReader {
  private readonly client: S3Client;

  constructor(private readonly settings: StorageSettings) {
    this.client = new S3Client({
      endpoint: settings.endpoint,
      region: settings.region,
      forcePathStyle: settings.forcePathStyle,
      credentials: {
        accessKeyId: settings.accessKeyId,
        secretAccessKey: settings.secretAccessKey,
      },
    });
  }

  async read(key: string): Promise<Buffer> {
    const result = await this.client.send(
      new GetObjectCommand({ Bucket: this.settings.bucket, Key: key }),
    );
    const bytes = await result.Body?.transformToByteArray();
    if (!bytes) throw new Error('empty body');
    return Buffer.from(bytes);
  }
}
