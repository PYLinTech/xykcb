import * as endpoints from '@/api/endpoints';
import { ApiError } from '@/api/types';

const CREDENTIAL_PREFIX = 'xykcb-cred1.';
const ENCRYPTED_CREDENTIAL_RE = /^xykcb-cred1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const MAX_RSA_OAEP_256_BYTES = 190;

interface CachedPublicKey {
  keyId: string;
  cryptoKey: CryptoKey;
}

let cachedKey: CachedPublicKey | null = null;
let inFlightKeyPromise: Promise<CachedPublicKey> | null = null;
let keyEpoch = 0;

function pemToSpkiBytes(pem: string): Uint8Array<ArrayBuffer> {
  const b64 = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function clearCachedPublicKey(): void {
  keyEpoch += 1;
  cachedKey = null;
  inFlightKeyPromise = null;
}

export function isEncryptedCredential(value: unknown): value is string {
  return typeof value === 'string' && ENCRYPTED_CREDENTIAL_RE.test(value.trim());
}

async function fetchAndImportPublicKey(
  forceRefresh = false,
  expectedEpoch = keyEpoch
): Promise<CachedPublicKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new ApiError(0, 'CRYPTO_UNAVAILABLE', 'Web Crypto API is unavailable in this context');
  }

  const res = await endpoints.getAuthPublicKey(forceRefresh);
  const keyId = String(res.keyId || '').trim();
  const pem = String(res.publicKey || '').trim();
  if (!keyId || !pem) {
    throw new ApiError(0, 'INTERNAL_ERROR', 'Invalid public key response from server');
  }

  const spkiBytes = pemToSpkiBytes(pem);
  const cryptoKey = await subtle.importKey(
    'spki',
    spkiBytes,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt']
  );

  const entry: CachedPublicKey = { keyId, cryptoKey };
  if (expectedEpoch === keyEpoch) {
    cachedKey = entry;
  }
  return entry;
}

async function getOrLoadPublicKey(forceRefresh = false): Promise<CachedPublicKey> {
  if (!forceRefresh && cachedKey) {
    return cachedKey;
  }
  if (forceRefresh) {
    keyEpoch += 1;
    cachedKey = null;
    inFlightKeyPromise = null;
  }
  if (!inFlightKeyPromise) {
    const reqEpoch = keyEpoch;
    let p: Promise<CachedPublicKey>;
    p = fetchAndImportPublicKey(forceRefresh, reqEpoch).finally(() => {
      if (inFlightKeyPromise === p) {
        inFlightKeyPromise = null;
      }
    });
    inFlightKeyPromise = p;
  }
  return inFlightKeyPromise;
}

export async function prefetchAuthPublicKey(): Promise<void> {
  try {
    await getOrLoadPublicKey(false);
  } catch {
    // Best-effort warmup before login submission
  }
}

const textEncoder = new TextEncoder();

export async function encryptCredential(
  input: { school: string; account: string; password: string },
  opts?: { forceRefreshKey?: boolean }
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new ApiError(0, 'CRYPTO_UNAVAILABLE', 'Web Crypto API is unavailable in this context');
  }

  const { keyId, cryptoKey } = await getOrLoadPublicKey(Boolean(opts?.forceRefreshKey));
  const payload = JSON.stringify({
    v: 1,
    sch: input.school.trim(),
    acc: input.account.trim(),
    pwd: input.password,
  });
  const encoded = textEncoder.encode(payload);
  if (encoded.byteLength > MAX_RSA_OAEP_256_BYTES) {
    throw new ApiError(400, 'BAD_REQUEST', 'Credentials exceed maximum encryption size');
  }
  const plainBytes = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  plainBytes.set(encoded);

  try {
    const cipherBuf = await subtle.encrypt({ name: 'RSA-OAEP' }, cryptoKey, plainBytes);
    return `${CREDENTIAL_PREFIX}${keyId}.${toBase64Url(new Uint8Array(cipherBuf))}`;
  } catch (err) {
    throw new ApiError(
      400,
      'CRYPTO_UNAVAILABLE',
      err instanceof Error ? err.message : 'Failed to encrypt credentials'
    );
  }
}
