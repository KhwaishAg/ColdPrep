import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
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

/**
 * What the worker may write and remove: an export file, and everything stored under a student's
 * own prefix when their account is deleted (SRS 8.2, NFR-008). It is a different class from the
 * reader on purpose, so the send path, which only ever reads, cannot be given the ability to
 * delete. Keys are always prefixed with the owner's id, and `deletePrefix` refuses anything that
 * is not.
 */
export class S3ObjectStore {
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

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.settings.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  /** Removes every object under `<area>/<userId>/`. Returns how many went. */
  async deletePrefix(prefix: string): Promise<number> {
    if (!/^[a-z-]+\/[A-Za-z0-9_-]{8,}\/$/.test(prefix)) {
      throw new Error('That is not a student prefix.');
    }
    let removed = 0;
    let token: string | undefined;
    do {
      const listed = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.settings.bucket,
          Prefix: prefix,
          ContinuationToken: token,
        }),
      );
      const keys = (listed.Contents ?? []).flatMap((o) => (o.Key ? [{ Key: o.Key }] : []));
      if (keys.length > 0) {
        await this.client.send(
          new DeleteObjectsCommand({
            Bucket: this.settings.bucket,
            Delete: { Objects: keys, Quiet: true },
          }),
        );
        removed += keys.length;
      }
      token = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (token);
    return removed;
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.settings.bucket, Key: key }));
  }
}
