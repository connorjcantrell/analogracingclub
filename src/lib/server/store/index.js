// The file store: original files, kept unchanged, each under the SHA-256 of
// its bytes. In production it is VersityGW, which serves a local folder
// through the S3 API; this module speaks only that API, so the same code can
// point at any S3 service by changing STORE_ENDPOINT.
//
//   keep(bucket, bytes, { ext, mediaType })   store the bytes, return their record
//   read(bucket, key)                         the bytes back, or null
//
// memoryStore() is the same interface in memory, for the tests.
import { createHash } from 'node:crypto';
import { AwsClient } from 'aws4fetch';
import { STORE_ENDPOINT, STORE_ACCESS_KEY, STORE_SECRET_KEY, STORE_REGION } from '../config.js';

/** Buckets: a named section of the store for one kind of file. */
export const BUCKETS = { events: 'events' };

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// What every keep() returns: the facts the graph records about a stored file.
const record = (bucket, bytes, { ext, mediaType }) => {
  const contentHash = sha256(bytes);
  return { contentHash, bucket, key: `${contentHash}.${ext}`, mediaType };
};

export function s3Store({ endpoint = STORE_ENDPOINT, accessKeyId = STORE_ACCESS_KEY, secretAccessKey = STORE_SECRET_KEY, region = STORE_REGION } = {}) {
  const base = endpoint.replace(/\/+$/, '');
  let client = null;
  const s3 = () => {
    if (!accessKeyId || !secretAccessKey) throw new Error('the file store needs STORE_ACCESS_KEY and STORE_SECRET_KEY (see .env.example)');
    return (client ??= new AwsClient({ accessKeyId, secretAccessKey, region, service: 's3' }));
  };
  const call = async (path, init) => {
    try { return await s3().fetch(`${base}${path}`, init); }
    catch (e) { if (/STORE_/.test(e.message)) throw e; throw new Error(`the file store is not reachable at ${endpoint} (${e.cause?.code ?? e.message})`); }
  };
  const fail = async (what, res) => new Error(`file store ${what} failed: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const made = new Set();
  // A bucket is made the first time it is written to. 409 means it is there.
  const ensureBucket = async (bucket) => {
    if (made.has(bucket)) return;
    const res = await call(`/${bucket}`, { method: 'PUT' });
    if (!res.ok && res.status !== 409) throw await fail(`create bucket ${bucket}`, res);
    made.add(bucket);
  };
  return {
    kind: 's3',
    async keep(bucket, bytes, meta) {
      const rec = record(bucket, bytes, meta);
      await ensureBucket(bucket);
      // Same bytes, same key: storing a file twice changes nothing.
      const res = await call(`/${bucket}/${rec.key}`, { method: 'PUT', headers: { 'content-type': rec.mediaType }, body: bytes });
      if (!res.ok) throw await fail(`write ${bucket}/${rec.key}`, res);
      return rec;
    },
    async read(bucket, key) {
      const res = await call(`/${bucket}/${key}`, { method: 'GET' });
      if (res.status === 404) return null;
      if (!res.ok) throw await fail(`read ${bucket}/${key}`, res);
      return Buffer.from(await res.arrayBuffer());
    },
    async health() {
      try { return (await call('/', { method: 'GET' })).ok; } catch { return false; }
    },
  };
}

/** The same interface in memory, for tests and for nothing else. */
export function memoryStore() {
  const objects = new Map();
  return {
    kind: 'memory',
    async keep(bucket, bytes, meta) {
      const rec = record(bucket, bytes, meta);
      objects.set(`${bucket}/${rec.key}`, Buffer.from(bytes));
      return rec;
    },
    async read(bucket, key) { return objects.get(`${bucket}/${key}`) ?? null; },
    async health() { return true; },
    keys: () => [...objects.keys()],
  };
}

let current = null;
export const store = () => (current ??= s3Store());
export const useStore = (s) => { current = s; };
