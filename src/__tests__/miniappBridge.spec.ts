import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetMiniappBridgeForTest,
  __setBridgeIdleTimeoutForTest,
  initMiniappBridge,
  isMiniappBridgeConfigured,
  isMiniappBridgeReady,
  isMiniProgramEnv,
  pickImageFromMiniapp,
  saveFileToMiniapp,
  scanQrFromMiniapp,
  syncAppearanceToMiniapp,
} from '@/platform/miniappBridge';
import {
  canonicalAppearance,
  canonicalHello,
  canonicalHelloAck,
  canonicalQrResult,
  canonicalTransfer,
  decodeChunkFrame,
  encodeChunkFrame,
  hasValidDocumentMagic,
  hasValidImageMagic,
  hmacSha256Hex,
  sha256Hex,
} from '@/platform/miniappBridgeCrypto';

const TEST_ROOM_ID = 'r_room99';
const TEST_TOKEN = 'web-token-0123456789abcdef0123456789';
const TEST_SESSION_KEY = 'session-secret-key-0123456789abcdef0123';

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readyState = MockWebSocket.CONNECTING;
  binaryType = 'blob';
  bufferedAmount = 0;
  sent: Array<string | ArrayBuffer> = [];
  url: string;
  private listeners = new Map<string, Array<(ev: unknown) => void>>();

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  addEventListener(type: string, cb: (ev: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(cb);
    this.listeners.set(type, list);
  }

  send(data: string | ArrayBuffer): void {
    this.sent.push(data);
  }

  close(code = 1000, reason = ''): void {
    this.readyState = MockWebSocket.CLOSED;
    this.emit('close', { code, reason });
  }

  triggerOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    this.emit('open', {});
  }

  triggerText(payload: Record<string, unknown>): void {
    this.emit('message', { data: JSON.stringify(payload) });
  }

  triggerBinary(data: Uint8Array): void {
    this.emit('message', {
      data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    });
  }

  private emit(type: string, ev: unknown): void {
    for (const cb of this.listeners.get(type) ?? []) {
      cb(ev);
    }
  }
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(idx: number) {
      return Array.from(store.keys())[idx] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, val: string) {
      store.set(key, val);
    },
  };
}

async function performHostHandshake(ws: MockWebSocket): Promise<void> {
  ws.triggerOpen();
  await vi.waitFor(() => {
    expect(ws.sent.some((m) => typeof m === 'string' && m.includes('"hello"'))).toBe(true);
  });
  const webHello = JSON.parse(
    ws.sent.find((m) => typeof m === 'string' && m.includes('"hello"')) as string
  ) as { v: number; role: string; nonce: string; mac: string };
  expect(webHello.v).toBe(2);
  const expectedWebHelloMac = await hmacSha256Hex(
    TEST_SESSION_KEY,
    canonicalHello(TEST_ROOM_ID, 'web', webHello.nonce)
  );
  expect(webHello.mac).toBe(expectedWebHelloMac);

  const hostAckMac = await hmacSha256Hex(
    TEST_SESSION_KEY,
    canonicalHelloAck(TEST_ROOM_ID, 'host', webHello.nonce)
  );
  ws.triggerText({
    v: 2,
    type: 'hello_ack',
    role: 'host',
    nonce: webHello.nonce,
    mac: hostAckMac,
  });

  await vi.waitFor(() => {
    expect(isMiniappBridgeReady()).toBe(true);
  });
}

describe('miniappBridge v2 integrity & lazy runtime', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    __resetMiniappBridgeForTest();
  });

  afterEach(() => {
    __resetMiniappBridgeForTest();
    vi.unstubAllGlobals();
  });

  it('encodes/decodes 20B frames and validates image/document magic bytes', () => {
    const id = '0123456789abcdef0123456789abcdef';
    const payload = new Uint8Array([10, 20, 30, 40, 50]);
    const frame = encodeChunkFrame(id, 42, payload);
    const decoded = decodeChunkFrame(frame);
    expect(decoded?.transferIdHex).toBe(id);
    expect(decoded?.chunkIndex).toBe(42);
    expect(Array.from(decoded!.payload)).toEqual([10, 20, 30, 40, 50]);

    expect(hasValidImageMagic(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(hasValidImageMagic(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(hasValidImageMagic(new Uint8Array([0x3c, 0x73, 0x63, 0x72]))).toBe(false);
    expect(hasValidDocumentMagic(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), 'grades.xlsx')).toBe(true);
    expect(hasValidDocumentMagic(new Uint8Array([0x00, 0x01, 0x02, 0x03]), 'grades.xlsx')).toBe(false);
  });

  it('does nothing outside WeChat MiniProgram UA', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      'xykcb_miniapp_bridge_v2',
      JSON.stringify({
        roomId: TEST_ROOM_ID,
        token: TEST_TOKEN,
        wsUrl: 'wss://relay.pylin.cn/v1/rooms/r_room99/ws',
        sessionKey: TEST_SESSION_KEY,
      })
    );
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Chrome/120.0.0.0' });
    vi.stubGlobal('sessionStorage', storage);
    vi.stubGlobal('WebSocket', MockWebSocket);

    initMiniappBridge();
    expect(isMiniProgramEnv()).toBe(false);
    expect(isMiniappBridgeConfigured()).toBe(false);
    expect(MockWebSocket.instances.length).toBe(0);
    expect(storage.getItem('xykcb_miniapp_bridge_v2')).toBeNull();
  });

  it('extracts and scrubs URL params, coalesces appearance sync, signs and serializes file exports', async () => {
    const storage = createMemoryStorage();
    const replaceState = vi.fn();
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 MicroMessenger miniProgram' });
    vi.stubGlobal('sessionStorage', storage);
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: vi.fn(),
    });
    vi.stubGlobal('window', {
      location: {
        href:
          `https://xykcb.pylin.cn/schedule?_mb_r=${TEST_ROOM_ID}` +
          `&_mb_t=${encodeURIComponent(TEST_TOKEN)}` +
          `&_mb_ws=${encodeURIComponent('wss://relay.pylin.cn/v1/rooms/r_room99/ws')}` +
          `&_mb_k=${encodeURIComponent(TEST_SESSION_KEY)}&tab=week`,
      },
      history: { state: { idx: 0 }, replaceState },
      setTimeout,
      clearTimeout,
      addEventListener: vi.fn(),
    });
    vi.stubGlobal('WebSocket', MockWebSocket);

    initMiniappBridge();
    expect(isMiniappBridgeConfigured()).toBe(true);
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState.mock.calls[0]![2]).toBe('/schedule?tab=week');

    // Coalesce multiple appearance updates in one tick
    syncAppearanceToMiniapp({
      language: 'zh-cn',
      themeMode: 'light',
      effectiveDark: false,
      brandHex: '#22c55e',
      title: '小雨课程表',
      animated: false,
    });
    syncAppearanceToMiniapp({
      language: 'en',
      themeMode: 'dark',
      effectiveDark: true,
      brandHex: '#3b82f6',
      title: 'Xiaoyu Schedule',
      animated: true,
    });

    await vi.waitFor(() => {
      expect(MockWebSocket.instances.length).toBe(1);
    });
    const ws = MockWebSocket.instances[0]!;
    await performHostHandshake(ws);

    await vi.waitFor(() => {
      expect(ws.sent.some((m) => typeof m === 'string' && m.includes('"appearance_sync"'))).toBe(true);
    });
    const apMsgs = ws.sent
      .filter((m): m is string => typeof m === 'string' && m.includes('"appearance_sync"'))
      .map((m) => JSON.parse(m) as Record<string, unknown>);
    expect(apMsgs.length).toBe(1);
    expect(apMsgs[0]!.language).toBe('en');
    const expectedApMac = await hmacSha256Hex(
      TEST_SESSION_KEY,
      canonicalAppearance(TEST_ROOM_ID, {
        language: 'en',
        themeMode: 'dark',
        effectiveDark: true,
        brandHex: '#3b82f6',
        title: 'Xiaoyu Schedule',
      })
    );
    expect(apMsgs[0]!.mac).toBe(expectedApMac);

    // Back-to-back serialized exports (both PK-headed .xlsx blobs)
    const zipHeader = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    const xlsx1 = new Uint8Array(150 * 1024);
    xlsx1.set(zipHeader, 0);
    const xlsx2 = new Uint8Array(32 * 1024);
    xlsx2.set(zipHeader, 0);

    const p1 = saveFileToMiniapp(
      new Blob([xlsx1], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      'a.xlsx',
      'document'
    );
    const p2 = saveFileToMiniapp(
      new Blob([xlsx2], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      'b.xlsx',
      'document'
    );

    await vi.waitFor(() => {
      expect(ws.sent.filter((m) => typeof m === 'string' && m.includes('"file_offer"')).length).toBe(1);
    });
    const offer1 = JSON.parse(
      ws.sent.find((m) => typeof m === 'string' && m.includes('"file_offer"')) as string
    ) as {
      id: string;
      filename: string;
      mime: string;
      size: number;
      totalChunks: number;
      sha256: string;
      mac: string;
    };
    expect(offer1.filename).toBe('a.xlsx');
    expect(offer1.sha256).toBe(await sha256Hex(xlsx1));
    expect(offer1.mac).toBe(
      await hmacSha256Hex(
        TEST_SESSION_KEY,
        canonicalTransfer(
          'w2h',
          TEST_ROOM_ID,
          offer1.id,
          '',
          'document',
          'a.xlsx',
          offer1.mime,
          offer1.size,
          offer1.totalChunks,
          offer1.sha256
        )
      )
    );

    // b.xlsx should NOT start until a.xlsx completes (serialized FIFO)
    expect(ws.sent.filter((m) => typeof m === 'string' && m.includes('"file_offer"')).length).toBe(1);
    ws.triggerText({ v: 2, type: 'file_done', id: offer1.id, ok: true, action: 'opened' });
    expect(await p1).toEqual({ ok: true, action: 'opened', reason: undefined });

    await vi.waitFor(() => {
      expect(ws.sent.filter((m) => typeof m === 'string' && m.includes('"file_offer"')).length).toBe(2);
    });
    const offer2 = JSON.parse(
      ws.sent.filter((m) => typeof m === 'string' && m.includes('"file_offer"'))[1] as string
    ) as { id: string; filename: string };
    expect(offer2.filename).toBe('b.xlsx');
    ws.triggerText({ v: 2, type: 'file_done', id: offer2.id, ok: true, action: 'opened' });
    expect(await p2).toEqual({ ok: true, action: 'opened', reason: undefined });
  });

  it('verifies uploaded PNG digest/MAC/magic and rejects tampered chunks, forged MAC, or invalid magic', async () => {
    const storage = createMemoryStorage();
    storage.setItem(
      'xykcb_miniapp_bridge_v2',
      JSON.stringify({
        roomId: TEST_ROOM_ID,
        token: TEST_TOKEN,
        wsUrl: 'wss://relay.pylin.cn/v1/rooms/r_room99/ws',
        sessionKey: TEST_SESSION_KEY,
      })
    );
    vi.stubGlobal('navigator', { userAgent: 'miniProgram' });
    vi.stubGlobal('sessionStorage', storage);
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: vi.fn(),
    });
    vi.stubGlobal('window', {
      location: { href: 'https://xykcb.pylin.cn/mine' },
      history: { state: null, replaceState: vi.fn() },
      setTimeout,
      clearTimeout,
      addEventListener: vi.fn(),
    });
    vi.stubGlobal('WebSocket', MockWebSocket);

    initMiniappBridge();
    await vi.waitFor(() => {
      expect(MockWebSocket.instances.length).toBe(1);
    });
    const ws = MockWebSocket.instances[0]!;
    await performHostHandshake(ws);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const pngSha = await sha256Hex(pngBytes);

    // Case 1: Valid upload
    const pick1 = pickImageFromMiniapp();
    await vi.waitFor(() => {
      expect(ws.sent.filter((m) => typeof m === 'string' && m.includes('"req_pick_image"')).length).toBe(1);
    });
    const req1 = JSON.parse(
      ws.sent.filter((m) => typeof m === 'string' && m.includes('"req_pick_image"'))[0] as string
    ) as { reqId: string };
    const up1 = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    ws.triggerText({
      v: 2,
      type: 'upload_offer',
      reqId: req1.reqId,
      id: up1,
      filename: 'bg.png',
      mime: 'image/png',
      size: pngBytes.byteLength,
      chunkSize: 131072,
      totalChunks: 1,
      sha256: pngSha,
      mac: await hmacSha256Hex(
        TEST_SESSION_KEY,
        canonicalTransfer('h2w', TEST_ROOM_ID, up1, req1.reqId, 'image', 'bg.png', 'image/png', pngBytes.byteLength, 1, pngSha)
      ),
    });
    ws.triggerBinary(encodeChunkFrame(up1, 0, pngBytes));
    const res1 = await pick1;
    expect(res1.status).toBe('ok');
    if (res1.status === 'ok') {
      expect(res1.file.name).toBe('bg.png');
      expect(res1.file.size).toBe(pngBytes.byteLength);
    }

    // Case 2: Corrupted byte in chunk -> INTEGRITY_CHECK_FAILED
    const pick2 = pickImageFromMiniapp();
    await vi.waitFor(() => {
      expect(ws.sent.filter((m) => typeof m === 'string' && m.includes('"req_pick_image"')).length).toBe(2);
    });
    const req2 = JSON.parse(
      ws.sent.filter((m) => typeof m === 'string' && m.includes('"req_pick_image"'))[1] as string
    ) as { reqId: string };
    const up2 = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    ws.triggerText({
      v: 2,
      type: 'upload_offer',
      reqId: req2.reqId,
      id: up2,
      filename: 'bg2.png',
      mime: 'image/png',
      size: pngBytes.byteLength,
      chunkSize: 131072,
      totalChunks: 1,
      sha256: pngSha,
      mac: await hmacSha256Hex(
        TEST_SESSION_KEY,
        canonicalTransfer('h2w', TEST_ROOM_ID, up2, req2.reqId, 'image', 'bg2.png', 'image/png', pngBytes.byteLength, 1, pngSha)
      ),
    });
    const tamperedBytes = new Uint8Array(pngBytes);
    tamperedBytes[tamperedBytes.length - 1] ^= 0xff;
    ws.triggerBinary(encodeChunkFrame(up2, 0, tamperedBytes));
    expect(await pick2).toEqual({ status: 'error', message: 'INTEGRITY_CHECK_FAILED' });

    // Case 3: Forged upload_offer MAC -> rejected immediately
    const pick3 = pickImageFromMiniapp();
    await vi.waitFor(() => {
      expect(ws.sent.filter((m) => typeof m === 'string' && m.includes('"req_pick_image"')).length).toBe(3);
    });
    const req3 = JSON.parse(
      ws.sent.filter((m) => typeof m === 'string' && m.includes('"req_pick_image"'))[2] as string
    ) as { reqId: string };
    ws.triggerText({
      v: 2,
      type: 'upload_offer',
      reqId: req3.reqId,
      id: 'cccccccccccccccccccccccccccccccc',
      filename: 'evil.png',
      mime: 'image/png',
      size: pngBytes.byteLength,
      chunkSize: 131072,
      totalChunks: 1,
      sha256: pngSha,
      mac: '0'.repeat(64),
    });
    expect(await pick3).toEqual({ status: 'error', message: 'INTEGRITY_CHECK_FAILED' });

    // Case 4: Valid MAC + SHA-256 but non-image payload magic bytes -> INVALID_IMAGE_FORMAT
    const pick4 = pickImageFromMiniapp();
    await vi.waitFor(() => {
      expect(ws.sent.filter((m) => typeof m === 'string' && m.includes('"req_pick_image"')).length).toBe(4);
    });
    const req4 = JSON.parse(
      ws.sent.filter((m) => typeof m === 'string' && m.includes('"req_pick_image"'))[3] as string
    ) as { reqId: string };
    const fakeBytes = new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e]);
    const fakeSha = await sha256Hex(fakeBytes);
    const up4 = 'dddddddddddddddddddddddddddddddd';
    ws.triggerText({
      v: 2,
      type: 'upload_offer',
      reqId: req4.reqId,
      id: up4,
      filename: 'not-an-image.png',
      mime: 'image/png',
      size: fakeBytes.byteLength,
      chunkSize: 131072,
      totalChunks: 1,
      sha256: fakeSha,
      mac: await hmacSha256Hex(
        TEST_SESSION_KEY,
        canonicalTransfer('h2w', TEST_ROOM_ID, up4, req4.reqId, 'image', 'not-an-image.png', 'image/png', fakeBytes.byteLength, 1, fakeSha)
      ),
    });
    ws.triggerBinary(encodeChunkFrame(up4, 0, fakeBytes));
    expect(await pick4).toEqual({ status: 'error', message: 'INVALID_IMAGE_FORMAT' });

    // Case 5: Signed QR scan vs tampered QR scan
    const scanOk = scanQrFromMiniapp();
    await vi.waitFor(() => {
      expect(ws.sent.filter((m) => typeof m === 'string' && m.includes('"req_scan_qr"')).length).toBe(1);
    });
    const qrReq1 = JSON.parse(
      ws.sent.filter((m) => typeof m === 'string' && m.includes('"req_scan_qr"'))[0] as string
    ) as { reqId: string };
    ws.triggerText({
      v: 2,
      type: 'scan_qr_result',
      reqId: qrReq1.reqId,
      rawValue: 'XYKCB:v1:valid',
      mac: await hmacSha256Hex(
        TEST_SESSION_KEY,
        canonicalQrResult(TEST_ROOM_ID, qrReq1.reqId, 'XYKCB:v1:valid')
      ),
    });
    expect(await scanOk).toEqual({ status: 'ok', rawValue: 'XYKCB:v1:valid' });

    const scanBad = scanQrFromMiniapp();
    await vi.waitFor(() => {
      expect(ws.sent.filter((m) => typeof m === 'string' && m.includes('"req_scan_qr"')).length).toBe(2);
    });
    const qrReq2 = JSON.parse(
      ws.sent.filter((m) => typeof m === 'string' && m.includes('"req_scan_qr"'))[1] as string
    ) as { reqId: string };
    ws.triggerText({
      v: 2,
      type: 'scan_qr_result',
      reqId: qrReq2.reqId,
      rawValue: 'XYKCB:v1:tampered',
      mac: 'f'.repeat(64),
    });
    expect(await scanBad).toEqual({ status: 'error', message: 'INTEGRITY_CHECK_FAILED' });
  });

  it('uses zero-relay on init & appearance sync, then lazily provisions, reuses, and idle-releases relay rooms on demand', async () => {
    const storage = createMemoryStorage();
    const replaceState = vi.fn();
    const navigateToCalls: string[] = [];
    const postMessages: unknown[] = [];

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const method = (init?.method || 'GET').toUpperCase();
      if (method === 'POST' && url.includes('/api/v1/miniapp/bridge/session')) {
        const idx = fetchMock.mock.calls.filter(
          ([, opts]) => ((opts as RequestInit | undefined)?.method || 'GET').toUpperCase() === 'POST'
        ).length;
        return new Response(
          JSON.stringify({
            code: 'OK',
            data: {
              roomId: `r_ondemand_${idx}`,
              hostToken: `host-token-ondemand-${idx}-0123456789abcdef`,
              webToken: `web-token-ondemand-${idx}-0123456789abcdef`,
              closeToken: `close-token-${idx}`,
              sessionKey: TEST_SESSION_KEY,
              wsUrl: `wss://relay.pylin.cn/v1/rooms/r_ondemand_${idx}/ws`,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (method === 'DELETE' && url.includes('/api/v1/miniapp/bridge/session')) {
        return new Response(JSON.stringify({ code: 'OK', data: { ok: true } }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 MicroMessenger miniProgram' });
    vi.stubGlobal('sessionStorage', storage);
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('window', {
      location: {
        href: 'https://xykcb.pylin.cn/schedule?_mb=2&_mb_lang=zh-cn&_mb_tm=system&_mb_dk=0&tab=week',
      },
      history: { state: { idx: 0 }, replaceState },
      setTimeout,
      clearTimeout,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      wx: {
        miniProgram: {
          navigateTo({ url, success }: { url: string; success?: () => void }) {
            navigateToCalls.push(url);
            success?.();
          },
          postMessage({ data }: { data: unknown }) {
            postMessages.push(data);
          },
        },
      },
    });
    vi.stubGlobal('WebSocket', MockWebSocket);
    __setBridgeIdleTimeoutForTest(200);

    // 1. Init allocates ZERO relay rooms and ZERO WebSockets
    initMiniappBridge();
    expect(isMiniappBridgeConfigured()).toBe(true);
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState.mock.calls[0]![2]).toBe('/schedule?tab=week');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(MockWebSocket.instances.length).toBe(0);
    expect(navigateToCalls.length).toBe(0);

    // 2. Initial appearance matching host boot tuple triggers ZERO navigateTo & ZERO relay
    syncAppearanceToMiniapp({
      language: 'zh-cn',
      themeMode: 'system',
      effectiveDark: false,
      brandHex: '#22c55e',
      title: '小雨课程表',
      animated: false,
    });
    await Promise.resolve();
    expect(navigateToCalls.length).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();

    // 3. Appearance change triggers lightweight native mode=ap navigateTo with ZERO relay
    syncAppearanceToMiniapp({
      language: 'en',
      themeMode: 'dark',
      effectiveDark: true,
      brandHex: '#3b82f6',
      title: 'Xiaoyu Schedule',
      animated: true,
    });
    await Promise.resolve();
    expect(navigateToCalls.length).toBe(1);
    expect(navigateToCalls[0]).toContain('/pages/bridge/bridge?mode=ap&');
    expect(navigateToCalls[0]).toContain('lang=en');
    expect(navigateToCalls[0]).toContain('dk=1');
    expect(navigateToCalls[0]).toContain('title=Xiaoyu%20Schedule');
    expect(navigateToCalls[0]).not.toContain('title=Xiaoyu+Schedule');
    expect(postMessages.length).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(MockWebSocket.instances.length).toBe(0);

    // 3b. Brand-only slider update does not spam navigateTo
    syncAppearanceToMiniapp({
      language: 'en',
      themeMode: 'dark',
      effectiveDark: true,
      brandHex: '#ef4444',
      title: 'Xiaoyu Schedule',
      animated: false,
    });
    await Promise.resolve();
    expect(navigateToCalls.length).toBe(1);

    // 4. First on-demand action provisions ONE relay session and transfers .xlsx
    const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
    const savePromise = saveFileToMiniapp(
      new Blob([zipBytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      'schedule.xlsx',
      'document'
    );

    await vi.waitFor(() => {
      expect(MockWebSocket.instances.length).toBe(1);
      expect(navigateToCalls.length).toBe(2);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(navigateToCalls[1]).toContain('/pages/bridge/bridge?mode=relay&');
    expect(navigateToCalls[1]).toContain('r=r_ondemand_1');

    const ws1 = MockWebSocket.instances[0]!;
    ws1.triggerOpen();
    await vi.waitFor(() => {
      expect(ws1.sent.some((m) => typeof m === 'string' && m.includes('"hello"'))).toBe(true);
    });
    const hello1 = JSON.parse(
      ws1.sent.find((m) => typeof m === 'string' && m.includes('"hello"')) as string
    ) as { nonce: string };
    ws1.triggerText({
      v: 2,
      type: 'hello_ack',
      role: 'host',
      nonce: hello1.nonce,
      mac: await hmacSha256Hex(TEST_SESSION_KEY, canonicalHelloAck('r_ondemand_1', 'host', hello1.nonce)),
    });
    await vi.waitFor(() => {
      expect(ws1.sent.some((m) => typeof m === 'string' && m.includes('"file_offer"'))).toBe(true);
    });
    const offer1 = JSON.parse(
      ws1.sent.find((m) => typeof m === 'string' && m.includes('"file_offer"')) as string
    ) as { id: string };
    ws1.triggerText({ v: 2, type: 'file_done', id: offer1.id, ok: true, action: 'opened' });
    expect(await savePromise).toEqual({ ok: true, action: 'opened', reason: undefined });

    // 5. Second action while still warm reuses existing session without new POST/navigateTo
    const scanPromise1 = scanQrFromMiniapp();
    await vi.waitFor(() => {
      expect(ws1.sent.some((m) => typeof m === 'string' && m.includes('"req_scan_qr"'))).toBe(true);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(navigateToCalls.length).toBe(2);
    const qrReq1 = JSON.parse(
      ws1.sent.find((m) => typeof m === 'string' && m.includes('"req_scan_qr"')) as string
    ) as { reqId: string };
    ws1.triggerText({
      v: 2,
      type: 'scan_qr_result',
      reqId: qrReq1.reqId,
      rawValue: 'XYKCB:v1:reused',
      mac: await hmacSha256Hex(TEST_SESSION_KEY, canonicalQrResult('r_ondemand_1', qrReq1.reqId, 'XYKCB:v1:reused')),
    });
    expect(await scanPromise1).toEqual({ status: 'ok', rawValue: 'XYKCB:v1:reused' });

    // 6. Idle release destroys WS + sends DELETE, then next action provisions r_ondemand_2
    await vi.waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([u, opts]) =>
            String(u).includes('/api/v1/miniapp/bridge/session') &&
            ((opts as RequestInit | undefined)?.method || '').toUpperCase() === 'DELETE' &&
            String((opts as RequestInit | undefined)?.body || '').includes('r_ondemand_1')
        )
      ).toBe(true);
    });

    const scanPromise2 = scanQrFromMiniapp();
    await vi.waitFor(() => {
      expect(MockWebSocket.instances.length).toBe(2);
      expect(navigateToCalls.length).toBe(3);
    });
    expect(navigateToCalls[2]).toContain('r=r_ondemand_2');
    const ws2 = MockWebSocket.instances[1]!;
    ws2.triggerOpen();
    await vi.waitFor(() => {
      expect(ws2.sent.some((m) => typeof m === 'string' && m.includes('"hello"'))).toBe(true);
    });
    const hello2 = JSON.parse(
      ws2.sent.find((m) => typeof m === 'string' && m.includes('"hello"')) as string
    ) as { nonce: string };
    ws2.triggerText({
      v: 2,
      type: 'hello_ack',
      role: 'host',
      nonce: hello2.nonce,
      mac: await hmacSha256Hex(TEST_SESSION_KEY, canonicalHelloAck('r_ondemand_2', 'host', hello2.nonce)),
    });
    await vi.waitFor(() => {
      expect(ws2.sent.some((m) => typeof m === 'string' && m.includes('"req_scan_qr"'))).toBe(true);
    });
    const qrReq2 = JSON.parse(
      ws2.sent.find((m) => typeof m === 'string' && m.includes('"req_scan_qr"')) as string
    ) as { reqId: string };
    ws2.triggerText({
      v: 2,
      type: 'scan_qr_result',
      reqId: qrReq2.reqId,
      rawValue: 'XYKCB:v1:fresh',
      mac: await hmacSha256Hex(TEST_SESSION_KEY, canonicalQrResult('r_ondemand_2', qrReq2.reqId, 'XYKCB:v1:fresh')),
    });
    expect(await scanPromise2).toEqual({ status: 'ok', rawValue: 'XYKCB:v1:fresh' });
  });
});
