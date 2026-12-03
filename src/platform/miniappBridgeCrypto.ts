const HEADER_BYTES = 20; // 16B transferId + 4B uint32BE chunkIndex
const MAX_HMAC_KEY_CACHE = 16;

const textEncoder = new TextEncoder();
const HEX_LUT = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
const hmacKeyCache = new Map<string, Promise<CryptoKey>>();

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    out += HEX_LUT[bytes[i]!]!;
  }
  return out;
}

function toBufferSource(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

function getHmacKey(keyStr: string): Promise<CryptoKey> {
  const cached = hmacKeyCache.get(keyStr);
  if (cached) return cached;
  if (hmacKeyCache.size >= MAX_HMAC_KEY_CACHE) {
    hmacKeyCache.clear();
  }
  const promise = crypto.subtle
    .importKey(
      'raw',
      textEncoder.encode(keyStr),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    )
    .catch((err) => {
      if (hmacKeyCache.get(keyStr) === promise) {
        hmacKeyCache.delete(keyStr);
      }
      throw err;
    });
  hmacKeyCache.set(keyStr, promise);
  return promise;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', toBufferSource(bytes));
  return bytesToHex(new Uint8Array(digest));
}

export async function hmacSha256Hex(keyStr: string, message: string): Promise<string> {
  const cryptoKey = await getHmacKey(keyStr);
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, textEncoder.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  let diff = a.length ^ b.length;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function generateHexId(byteLen = 16): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function hexToBytes16(hex: string): Uint8Array {
  if (!/^[0-9a-f]{32}$/i.test(hex)) {
    throw new Error('Invalid transferId hex');
  }
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function encodeChunkFrame(
  transferIdHex: string,
  chunkIndex: number,
  payload: Uint8Array
): Uint8Array {
  const idBytes = hexToBytes16(transferIdHex);
  const frame = new Uint8Array(HEADER_BYTES + payload.byteLength);
  frame.set(idBytes, 0);
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  view.setUint32(16, chunkIndex >>> 0, false);
  if (payload.byteLength > 0) {
    frame.set(payload, HEADER_BYTES);
  }
  return frame;
}

export function decodeChunkFrame(raw: ArrayBuffer | Uint8Array): {
  transferIdHex: string;
  chunkIndex: number;
  payload: Uint8Array;
} | null {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.byteLength < HEADER_BYTES) return null;
  const transferIdHex = bytesToHex(bytes.subarray(0, 16));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunkIndex = view.getUint32(16, false);
  return {
    transferIdHex,
    chunkIndex,
    payload: bytes.subarray(HEADER_BYTES),
  };
}

export function canonicalHello(roomId: string, role: string, nonce: string): string {
  return `hello\n${roomId}\n${role}\n${nonce}`;
}

export function canonicalHelloAck(roomId: string, role: string, nonce: string): string {
  return `hello_ack\n${roomId}\n${role}\n${nonce}`;
}

export function canonicalAppearance(
  roomId: string,
  p: {
    language: string;
    themeMode: string;
    effectiveDark: boolean;
    brandHex: string;
    title: string;
  }
): string {
  return `ap\n${roomId}\n${p.language}\n${p.themeMode}\n${p.effectiveDark ? '1' : '0'}\n${p.brandHex}\n${p.title}`;
}

export function canonicalTransfer(
  dir: 'w2h' | 'h2w',
  roomId: string,
  id: string,
  reqId: string,
  kind: string,
  filename: string,
  mime: string,
  size: number,
  totalChunks: number,
  sha256: string
): string {
  return `${dir}\n${roomId}\n${id}\n${reqId}\n${kind}\n${filename}\n${mime}\n${size}\n${totalChunks}\n${sha256}`;
}

export function canonicalQrResult(roomId: string, reqId: string, rawValue: string): string {
  return `qr\n${roomId}\n${reqId}\n${rawValue}`;
}

export function hasValidImageMagic(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 3) return false;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return true;
  }
  // GIF: GIF87a / GIF89a
  if (
    bytes.byteLength >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return true;
  }
  // WebP: RIFF....WEBP
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return true;
  }
  return false;
}

export function hasValidDocumentMagic(bytes: Uint8Array, filename: string): boolean {
  const lower = String(filename || '').toLowerCase();
  if (
    lower.endsWith('.xlsx') ||
    lower.endsWith('.docx') ||
    lower.endsWith('.pptx') ||
    lower.endsWith('.zip')
  ) {
    return (
      bytes.byteLength >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04
    );
  }
  if (lower.endsWith('.pdf')) {
    return (
      bytes.byteLength >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    );
  }
  return bytes.byteLength > 0;
}
