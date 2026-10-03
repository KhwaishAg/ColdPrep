/**
 * The object-storage boundary (NFR-014, SRS 3.2).
 *
 * Resumes and documents live in S3-compatible storage — MinIO locally, a
 * managed bucket in production. Implemented in step 1.2.
 *
 * SRS 7 constrains uploads: size and type restricted, malware-scanned where
 * feasible. Those checks belong in the domain, before `put` is called, so they
 * cannot be skipped by using a different storage backend.
 *
 * Nothing is served from a public URL. Reads go through a short-lived signed
 * URL, because a resume is personal data and a bucket-public object is
 * indexable forever.
 */

export interface PutObjectRequest {
  /** Storage key. Always prefixed with the owner's id, so keys are unguessable
   *  and a listing cannot cross accounts. */
  readonly key: string;
  readonly body: Buffer;
  readonly contentType: string;
  /** Non-sensitive only; object metadata is not a private store. */
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface ObjectStoragePort {
  put(request: PutObjectRequest): Promise<{ key: string; sizeBytes: number }>;

  get(key: string): Promise<{ body: Buffer; contentType: string }>;

  /** A time-limited download link. Minutes, not days. */
  signedUrl(key: string, expiresInSeconds: number): Promise<string>;

  delete(key: string): Promise<void>;

  /** True when the bucket is reachable, for the health endpoint. */
  isReachable(): Promise<boolean>;
}

export const OBJECT_STORAGE_PORT = 'OBJECT_STORAGE_PORT';
