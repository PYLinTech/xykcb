const HEADER_BYTES = 20; // 16B transferId + 4B uint32BE chunkIndex

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256BytesSync(data: Uint8Array): Uint8Array {
  const bitLenHi = Math.floor((data.byteLength * 8) / 0x100000000);
  const bitLenLo = (data.byteLength * 8) >>> 0;
  const paddedLen = Math.ceil((data.byteLength + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data, 0);
  padded[data.byteLength] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 8, bitLenHi >>> 0, false);
  dv.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = dv.getUint32(off + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 =
        ((w[i - 15]! >>> 7) | (w[i - 15]! << 25)) ^
        ((w[i - 15]! >>> 18) | (w[i - 15]! << 14)) ^
        (w[i - 15]! >>> 3);
      const s1 =
        ((w[i - 2]! >>> 17) | (w[i - 2]! << 15)) ^
        ((w[i - 2]! >>> 19) | (w[i - 2]! << 13)) ^
        (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

function utf8Encode(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const encoded = unescape(encodeURIComponent(text));
  const out = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i += 1) {
    out[i] = encoded.charCodeAt(i);
  }
  return out;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    try {
      const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes));
      return bytesToHex(new Uint8Array(digest));
    } catch {
      // Fall back to pure JS SHA-256 when subtle is restricted
    }
  }
  return bytesToHex(sha256BytesSync(bytes));
}

export async function hmacSha256Hex(keyStr: string, message: string): Promise<string> {
  const keyBytes = utf8Encode(keyStr);
  const msgBytes = utf8Encode(message);

  if (
    typeof crypto !== 'undefined' &&
    crypto.subtle &&
    typeof crypto.subtle.importKey === 'function' &&
    typeof crypto.subtle.sign === 'function'
  ) {
    try {
      const cryptoKey = await crypto.subtle.importKey(
        'raw',
        toArrayBuffer(keyBytes),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      );
      const sig = await crypto.subtle.sign('HMAC', cryptoKey, toArrayBuffer(msgBytes));
      return bytesToHex(new Uint8Array(sig));
    } catch {
      // Fall through to pure JS HMAC-SHA256
    }
  }

  let normalizedKey = keyBytes;
  if (normalizedKey.byteLength > 64) {
    normalizedKey = sha256BytesSync(normalizedKey);
  }
  const oPad = new Uint8Array(64 + 32);
  const iPad = new Uint8Array(64 + msgBytes.byteLength);
  for (let i = 0; i < 64; i += 1) {
    const k = i < normalizedKey.byteLength ? normalizedKey[i]! : 0;
    iPad[i] = k ^ 0x36;
    oPad[i] = k ^ 0x5c;
  }
  iPad.set(msgBytes, 64);
  oPad.set(sha256BytesSync(iPad), 64);
  return bytesToHex(sha256BytesSync(oPad));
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
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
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
