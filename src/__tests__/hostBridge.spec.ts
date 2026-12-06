import { createPinia, setActivePinia } from 'pinia';
import { createApp } from 'vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AboutPane from '@/components/mine/AboutPane.vue';
import { useToast } from '@/composables/useToast';
import zhCnMessages from '@/i18n/locales/zh-cn';
import {
  __isMiniappRuntimeReadyForTest,
  __resetHostBridgeForTest,
  __setMiniappIdleTimeoutForTest,
  getRuntimeEnv,
  getRuntimeEnvI18nKey,
  hostBridge,
  initHostBridge,
  isAppEnv,
  isEmbeddedHost,
  isMiniProgramEnv,
  type XykcbAppBridge,
} from '@/platform/host';
import { useSettingsStore } from '@/stores/settings';
import {
  canonicalAppearance,
  canonicalHello,
  canonicalHelloAck,
  canonicalQrResult,
  canonicalTransfer,
  constantTimeEqual,
  decodeChunkFrame,
  encodeChunkFrame,
  hasValidDocumentMagic,
  hasValidImageMagic,
  hmacSha256Hex,
  sha256Hex,
} from '@/platform/miniappBridgeCrypto';

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readonly url: string;
  binaryType = 'blob';
  readyState = FakeWebSocket.CONNECTING;
  bufferedAmount = 0;
  readonly sent: Array<string | ArrayBuffer> = [];
  private readonly listeners = new Map<string, Set<(ev: unknown) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type: string, cb: (ev: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(cb);
  }

  send(data: string | ArrayBuffer): void {
    this.sent.push(data);
  }

  close(code = 1000): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.emit('close', { code });
  }

  emitOpen(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.emit('open', {});
  }

  emitMessage(data: string | ArrayBuffer): void {
    this.emit('message', { data });
  }

  private emit(type: string, ev: unknown): void {
    for (const cb of this.listeners.get(type) ?? []) {
      cb(ev);
    }
  }
}

const PNG_SAMPLE = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03,
]);
const XLSX_SAMPLE = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00]);
const SESSION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef';

describe('unified host bridge & UA detection', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    __resetHostBridgeForTest();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    __resetHostBridgeForTest();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('detects runtime strictly from User-Agent without redundant fallbacks', () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Linux; Android 15) XYKCBApp/5.0.0',
    });
    expect(getRuntimeEnv()).toBe('app');
    expect(isAppEnv()).toBe(true);
    expect(isMiniProgramEnv()).toBe(false);
    expect(isEmbeddedHost()).toBe(true);
    expect(getRuntimeEnvI18nKey()).toBe('mine.about.runtimeApp');

    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 MicroMessenger/8.0 miniProgram',
    });
    expect(getRuntimeEnv()).toBe('miniprogram');
    expect(isAppEnv()).toBe(false);
    expect(isMiniProgramEnv()).toBe(true);
    expect(isEmbeddedHost()).toBe(true);
    expect(getRuntimeEnvI18nKey()).toBe('mine.about.runtimeMiniProgram');

    // No cross-fallback when UA does not match
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1.15',
    });
    (window as Window & { __wxjs_environment?: string }).__wxjs_environment = 'miniprogram';
    (window as Window).XYKCBApp = {
      isApp: true,
      platform: 'android',
      versionName: '5.0.0',
      versionCode: 1,
      packageName: 'cn.pylin.xykcb',
      openSettings: () => true,
      checkUpdate: () => true,
      getAppInfo: () => ({
        platform: 'android',
        versionName: '5.0.0',
        versionCode: 1,
        packageName: 'cn.pylin.xykcb',
      }),
    };
    expect(getRuntimeEnv()).toBe('web');
    expect(isEmbeddedHost()).toBe(false);
    expect(getRuntimeEnvI18nKey()).toBe('mine.about.runtimeWeb');

    delete (window as Window & { __wxjs_environment?: string }).__wxjs_environment;
    delete (window as Window).XYKCBApp;
  });

  it('handles web saveFile timing, capabilities, and consent revocation', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36',
    });

    const createObjectURL = vi.fn(() => 'blob:web-test-1');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

    const clickedDownloads: string[] = [];
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        vi.spyOn(el as HTMLAnchorElement, 'click').mockImplementation(() => {
          clickedDownloads.push((el as HTMLAnchorElement).download);
        });
      }
      return el;
    });

    expect(hostBridge.env).toBe('web');
    expect(hostBridge.capabilities).toEqual({
      openAppSettings: false,
      nativeSaveFile: false,
      nativePickImage: false,
      nativePickFile: false,
      nativeScanQr: false,
      shareTimeline: false,
      stayInShellOnRevoke: false,
    });
    expect(hostBridge.openAppSettings()).toBe(false);
    expect(hostBridge.joinQQGroup('5qSyFS9b8D1iglO-8U4LkXLX8DtMLVSj', '1047462477')).toBe(false);
    expect(await hostBridge.pickImage()).toEqual({ status: 'unsupported' });
    expect(await hostBridge.pickFile()).toEqual({ status: 'unsupported' });
    expect(await hostBridge.scanQr()).toEqual({ status: 'unsupported' });

    const blob = new Blob([XLSX_SAMPLE], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const savePromise = hostBridge.saveFile(blob, 'grades.xlsx', {
      kind: 'document',
      batchIndex: 1,
    });
    await vi.advanceTimersByTimeAsync(179);
    expect(clickedDownloads).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    const res = await savePromise;
    expect(res).toEqual({ ok: true, handledByHost: false });
    expect(clickedDownloads).toEqual(['grades.xlsx']);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:web-test-1');
  });

  it('handles app adapter bridge delegation, hardware back binding, and 4000ms revoke', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Linux; Android 15) XYKCBApp/5.0.0',
    });
    delete (window as Window).XYKCBApp;
    delete (window as Window).__xykcbHandleBack;
    delete (window as Window).__xykcbShowExitHint;
    useToast().toasts.value = [];

    initHostBridge();
    expect(typeof window.__xykcbHandleBack).toBe('function');
    expect(typeof window.__xykcbShowExitHint).toBe('function');
    expect(hostBridge.capabilities.openAppSettings).toBe(false);

    expect(window.__xykcbShowExitHint?.(2000)).toBe(true);
    expect(useToast().toasts.value).toHaveLength(1);
    expect(useToast().toasts.value[0]?.message).toBe(zhCnMessages.app.pressBackAgainToExit);
    expect(useToast().toasts.value[0]?.tone).toBe('info');
    useToast().toasts.value = [];

    const openSettings = vi.fn(() => true);
    const checkUpdate = vi.fn(() => true);
    const joinQQGroup = vi.fn(() => true);
    const syncAppearance = vi.fn();
    const appInfo = {
      platform: 'android',
      versionName: '5.0.0',
      versionCode: 26120101,
      packageName: 'cn.pylin.xykcb',
    };
    const nativeBridge: XykcbAppBridge = {
      isApp: true,
      ...appInfo,
      openSettings,
      checkUpdate,
      joinQQGroup,
      getAppInfo: () => appInfo,
      syncAppearance,
    };
    window.XYKCBApp = nativeBridge;

    expect(hostBridge.capabilities).toEqual({
      openAppSettings: true,
      nativeSaveFile: false,
      nativePickImage: false,
      nativePickFile: false,
      nativeScanQr: false,
      shareTimeline: false,
      stayInShellOnRevoke: true,
    });
    expect(await hostBridge.pickFile()).toEqual({ status: 'unsupported' });
    expect(hostBridge.openAppSettings()).toBe(true);
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(hostBridge.checkAppUpdate()).toBe(true);
    expect(hostBridge.joinQQGroup('5qSyFS9b8D1iglO-8U4LkXLX8DtMLVSj', '1047462477')).toBe(true);
    expect(joinQQGroup).toHaveBeenCalledWith('5qSyFS9b8D1iglO-8U4LkXLX8DtMLVSj', '1047462477');
    expect(hostBridge.getAppInfo()).toEqual(appInfo);
    hostBridge.syncAppearance({
      language: 'zh-cn',
      themeMode: 'dark',
      effectiveDark: true,
      brandHex: '#34c759',
      title: '小雨课程表',
      animated: false,
    });
    expect(syncAppearance).toHaveBeenCalledWith('dark', '#34c759', 'zh-cn');

    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:app-test-1'),
      revokeObjectURL,
    });
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        vi.spyOn(el as HTMLAnchorElement, 'click').mockImplementation(() => {});
      }
      return el;
    });

    const saveRes = await hostBridge.saveFile(new Blob([PNG_SAMPLE]), 'qr.png', { kind: 'image' });
    expect(saveRes).toEqual({ ok: true, handledByHost: true });
    await vi.advanceTimersByTimeAsync(1500);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2500);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:app-test-1');

    delete window.XYKCBApp;
  });

  it('handles miniapp _ap scrubbing, WeixinJSBridge sync, and on-demand relay lifecycle', async () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 MicroMessenger/8.0 miniProgram',
    });
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);

    const replaceStateSpy = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: new URL('https://xykcb.pylin.cn/schedule?_ap=en.dark.1&week=3'),
    });

    const invokeCalls: Array<{ name: string; arg: Record<string, unknown> }> = [];
    const wxBridge = {
      invoke: vi.fn(
        (
          api: string,
          payload: { name: string; arg: Record<string, unknown> },
          cb?: (res?: { errMsg?: string }) => void
        ) => {
          expect(api).toBe('invokeMiniProgramAPI');
          invokeCalls.push(payload);
          cb?.({ errMsg: 'invokeMiniProgramAPI:ok' });
        }
      ),
    };
    (window as unknown as { WeixinJSBridge?: unknown }).WeixinJSBridge = wxBridge;

    const deletedBodies: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        const method = String(init?.method || 'GET').toUpperCase();
        if (method === 'POST' && input.includes('/api/v1/miniapp/bridge/session')) {
          return new Response(
            JSON.stringify({
              code: 'OK',
              data: {
                roomId: 'room_host_001',
                hostToken: 'host_token_1234567890abcdef',
                webToken: 'web_token_1234567890abcdef',
                closeToken: 'close_token_1234567890',
                sessionKey: SESSION_KEY,
                wsUrl: 'wss://repeater.pylin.cn/ws',
                expiresIdleSeconds: 180,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (method === 'DELETE' && input.includes('/api/v1/miniapp/bridge/session')) {
          deletedBodies.push(String(init?.body || ''));
          return new Response(JSON.stringify({ code: 'OK' }), { status: 200 });
        }
        return new Response('not found', { status: 404 });
      })
    );

    initHostBridge();
    expect(replaceStateSpy).toHaveBeenCalledWith(
      window.history.state,
      '',
      '/schedule?week=3'
    );
    expect(hostBridge.capabilities).toEqual({
      openAppSettings: false,
      nativeSaveFile: true,
      nativePickImage: true,
      nativePickFile: true,
      nativeScanQr: true,
      shareTimeline: true,
      stayInShellOnRevoke: true,
    });

    // Initial appearance matching _ap=en.dark.1 suppresses cold-boot duplicate bridge jump
    hostBridge.syncAppearance({
      language: 'en',
      themeMode: 'dark',
      effectiveDark: true,
      brandHex: '#22c55e',
      title: 'Xiaoyu Schedule',
      animated: false,
    });
    await vi.dynamicImportSettled();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(invokeCalls).toHaveLength(0);

    // Brand-color-only change sends passive postMessage WITHOUT navigateTo
    hostBridge.syncAppearance({
      language: 'en',
      themeMode: 'dark',
      effectiveDark: true,
      brandHex: '#3b82f6',
      title: 'Xiaoyu Schedule',
      animated: false,
    });
    await vi.waitFor(() => {
      expect(invokeCalls.map((c) => c.name)).toEqual(['postMessage']);
    });

    // Changing theme fires postMessage + navigateTo?mode=ap&act=theme
    hostBridge.syncAppearance({
      language: 'en',
      themeMode: 'light',
      effectiveDark: false,
      brandHex: '#3b82f6',
      title: 'Xiaoyu Schedule',
      animated: true,
    });
    await vi.waitFor(() => {
      expect(invokeCalls.map((c) => c.name)).toEqual(['postMessage', 'postMessage', 'navigateTo']);
    });
    expect(String(invokeCalls[2]!.arg.url)).toContain('/pages/bridge/bridge?mode=ap&act=theme&');
    expect(String(invokeCalls[2]!.arg.url)).toContain('bg=%233b82f6');

    // Changing language fires postMessage + navigateTo?mode=ap&act=lang
    hostBridge.syncAppearance({
      language: 'zh-cn',
      themeMode: 'light',
      effectiveDark: false,
      brandHex: '#3b82f6',
      title: '小雨课程表',
      animated: false,
    });
    await vi.waitFor(() => {
      expect(invokeCalls.map((c) => c.name)).toEqual([
        'postMessage',
        'postMessage',
        'navigateTo',
        'postMessage',
        'navigateTo',
      ]);
    });
    expect(String(invokeCalls[4]!.arg.url)).toContain('/pages/bridge/bridge?mode=ap&act=lang&');

    // Trigger on-demand saveFile('document') and simulate relay handshake
    __setMiniappIdleTimeoutForTest(400);
    const savePromise = hostBridge.saveFile(new Blob([XLSX_SAMPLE]), 'grades.xlsx', {
      kind: 'document',
    });

    await vi.waitFor(() => {
      expect(FakeWebSocket.instances).toHaveLength(1);
    });
    expect(
      invokeCalls.some(
        (c) =>
          c.name === 'navigateTo' &&
          String(c.arg.url).includes('/pages/bridge/bridge?mode=relay&act=save_doc&') &&
          String(c.arg.url).includes('&idle=180')
      )
    ).toBe(true);
    const ws = FakeWebSocket.instances[0]!;
    ws.emitOpen();
    await vi.waitFor(() => {
      expect(ws.sent.length).toBeGreaterThanOrEqual(1);
    });

    const helloWeb = JSON.parse(String(ws.sent[0])) as { type: string; nonce: string };
    expect(helloWeb.type).toBe('hello');
    const ackMac = await hmacSha256Hex(
      SESSION_KEY,
      canonicalHelloAck('room_host_001', 'host', helloWeb.nonce)
    );
    ws.emitMessage(
      JSON.stringify({ v: 2, type: 'hello_ack', role: 'host', nonce: helloWeb.nonce, mac: ackMac })
    );

    let fileOffer: { id: string } | undefined;
    await vi.waitFor(() => {
      expect(__isMiniappRuntimeReadyForTest()).toBe(true);
      const sentMsgs = ws.sent
        .filter((s): s is string => typeof s === 'string')
        .map((s) => JSON.parse(s) as { type: string; id?: string });
      fileOffer = sentMsgs.find((m) => m.type === 'file_offer') as { id: string } | undefined;
      expect(fileOffer).toBeTruthy();
      expect(ws.sent.some((s) => s instanceof ArrayBuffer)).toBe(true);
    });
    const binaryFrames = ws.sent.filter((s): s is ArrayBuffer => s instanceof ArrayBuffer);
    expect(binaryFrames).toHaveLength(1);
    const decoded = decodeChunkFrame(binaryFrames[0]!);
    expect(decoded?.transferIdHex).toBe(fileOffer!.id);

    ws.emitMessage(
      JSON.stringify({ v: 2, type: 'file_done', id: fileOffer!.id, ok: true, action: 'save' })
    );
    const saveRes = await savePromise;
    expect(saveRes).toEqual({
      ok: true,
      handledByHost: true,
      action: 'save',
      reason: undefined,
    });

    // Trigger scanQr over live relay socket (opens bridge mode=act&act=scan_qr)
    const scanPromise = hostBridge.scanQr();
    let scanReq: { reqId: string } | undefined;
    await vi.waitFor(() => {
      expect(
        invokeCalls.some(
          (c) =>
            c.name === 'navigateTo' &&
            String(c.arg.url).includes('/pages/bridge/bridge?mode=act&act=scan_qr')
        )
      ).toBe(true);
      scanReq = ws.sent
        .filter((s): s is string => typeof s === 'string')
        .map((s) => JSON.parse(s) as { type: string; reqId?: string })
        .find((m) => m.type === 'req_scan_qr') as { reqId: string } | undefined;
      expect(scanReq).toBeTruthy();
    });

    const qrValue = 'XYKCB:DUTY:TEST';
    const qrMac = await hmacSha256Hex(
      SESSION_KEY,
      canonicalQrResult('room_host_001', scanReq!.reqId, qrValue)
    );
    ws.emitMessage(
      JSON.stringify({
        v: 2,
        type: 'scan_qr_result',
        reqId: scanReq!.reqId,
        rawValue: qrValue,
        mac: qrMac,
      })
    );
    expect(await scanPromise).toEqual({ status: 'ok', rawValue: qrValue });

    // While WS is warm: changing theme still navigates to bridge?mode=ap&act=theme&ts=...
    // without emitting a duplicate WS appearance_sync frame
    const navCountBeforeWarmTheme = invokeCalls.filter((c) => c.name === 'navigateTo').length;
    const wsSentCountBeforeWarmTheme = ws.sent.filter((s) => typeof s === 'string').length;
    hostBridge.syncAppearance({
      language: 'zh-cn',
      themeMode: 'dark',
      effectiveDark: true,
      brandHex: '#3b82f6',
      title: '小雨课程表',
      animated: true,
    });
    await vi.waitFor(() => {
      expect(invokeCalls.filter((c) => c.name === 'navigateTo').length).toBe(
        navCountBeforeWarmTheme + 1
      );
    });
    const warmThemeNav = invokeCalls
      .filter((c) => c.name === 'navigateTo')
      .at(-1)!;
    expect(String(warmThemeNav.arg.url)).toMatch(
      /\/pages\/bridge\/bridge\?mode=ap&act=theme&.*&ts=\d+/
    );
    const warmThemeWsFrames = ws.sent
      .slice(wsSentCountBeforeWarmTheme)
      .filter((s): s is string => typeof s === 'string')
      .map((s) => JSON.parse(s) as { type: string });
    expect(warmThemeWsFrames.some((m) => m.type === 'appearance_sync')).toBe(false);

    // While WS is warm: brand-color-only change sends WS appearance_sync + postMessage (both with ts)
    // and does NOT call navigateTo
    const navCountBeforeBrand = invokeCalls.filter((c) => c.name === 'navigateTo').length;
    const postCountBeforeBrand = invokeCalls.filter((c) => c.name === 'postMessage').length;
    hostBridge.syncAppearance({
      language: 'zh-cn',
      themeMode: 'dark',
      effectiveDark: true,
      brandHex: '#ec4899',
      title: '小雨课程表',
      animated: false,
    });
    await vi.waitFor(() => {
      expect(invokeCalls.filter((c) => c.name === 'postMessage').length).toBe(
        postCountBeforeBrand + 1
      );
      const apWs = ws.sent
        .filter((s): s is string => typeof s === 'string')
        .map((s) => JSON.parse(s) as { type: string; brandHex?: string; ts?: number })
        .find((m) => m.type === 'appearance_sync' && m.brandHex === '#ec4899');
      expect(apWs).toBeTruthy();
      expect(typeof apWs!.ts).toBe('number');
    });
    expect(invokeCalls.filter((c) => c.name === 'navigateTo').length).toBe(navCountBeforeBrand);

    // Idle release tears down WS and deletes remote session
    await vi.waitFor(() => {
      expect(__isMiniappRuntimeReadyForTest()).toBe(false);
      expect(deletedBodies.length).toBeGreaterThanOrEqual(1);
    });

    delete (window as unknown as { WeixinJSBridge?: unknown }).WeixinJSBridge;
  });

  it('extends transfer timeout to 300s after final file_ack for native UI handoff', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const { MiniappBridgeRuntime } = await import('@/platform/miniappBridgeRuntime');

    const rt = new MiniappBridgeRuntime(
      {
        roomId: 'room_timeout_01',
        token: 'web_token_1234567890abcdef',
        wsUrl: 'wss://repeater.pylin.cn/ws',
        sessionKey: SESSION_KEY,
      },
      { idleTimeoutMs: 0 }
    );
    try {
      rt.start();
      const ws = FakeWebSocket.instances[0]!;
      ws.emitOpen();
      for (let i = 0; i < 20 && ws.sent.length === 0; i += 1) {
        await vi.advanceTimersByTimeAsync(10);
      }
      expect(ws.sent.length).toBeGreaterThanOrEqual(1);
      const hello = JSON.parse(String(ws.sent[0])) as { nonce: string };
      const ackMac = await hmacSha256Hex(
        SESSION_KEY,
        canonicalHelloAck('room_timeout_01', 'host', hello.nonce)
      );
      ws.emitMessage(
        JSON.stringify({ v: 2, type: 'hello_ack', role: 'host', nonce: hello.nonce, mac: ackMac })
      );
      for (let i = 0; i < 20 && !rt.isReady(); i += 1) {
        await vi.advanceTimersByTimeAsync(10);
      }
      expect(rt.isReady()).toBe(true);

      const waitForOffer = async (filename: string) => {
        for (let i = 0; i < 50; i += 1) {
          const hit = ws.sent
            .filter((s): s is string => typeof s === 'string')
            .map((s) => JSON.parse(s) as { type: string; id?: string; filename?: string })
            .find((m) => m.type === 'file_offer' && m.filename === filename);
          if (hit) return hit;
          await vi.advanceTimersByTimeAsync(10);
        }
        return undefined;
      };

      // Case 1: stall before final chunk ack still times out at 30s
      const stalledPromise = rt.saveFile(new Blob([XLSX_SAMPLE]), 'stall.xlsx', 'document');
      expect(await waitForOffer('stall.xlsx')).toBeTruthy();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(await stalledPromise).toEqual({ ok: false, reason: 'TRANSFER_TIMEOUT' });

      // Case 2: after final chunk ack (acked === totalChunks - 1), stays alive past 30s (e.g. 40s)
      // while waiting in album permission / openDocument UI, and resolves cleanly on file_done
      const handoffPromise = rt.saveFile(new Blob([PNG_SAMPLE]), 'qr.png', 'image');
      const handoffOffer = await waitForOffer('qr.png');
      expect(handoffOffer).toBeTruthy();

      ws.emitMessage(
        JSON.stringify({ v: 2, type: 'file_ack', id: handoffOffer!.id, acked: 0, received: 1 })
      );
      await vi.advanceTimersByTimeAsync(40_000);
      ws.emitMessage(
        JSON.stringify({ v: 2, type: 'file_done', id: handoffOffer!.id, ok: true, action: 'saved' })
      );
      expect(await handoffPromise).toEqual({ ok: true, action: 'saved', reason: undefined });
    } finally {
      rt.destroy();
    }
  });

  it('computes identical Web Crypto digests for aligned buffers and offset subarrays', async () => {
    const backed = new Uint8Array([9, 8, ...PNG_SAMPLE, 7, 6]);
    const sub = backed.subarray(2, 2 + PNG_SAMPLE.byteLength);
    expect(await sha256Hex(PNG_SAMPLE)).toBe(await sha256Hex(sub));

    const mac1 = await hmacSha256Hex(SESSION_KEY, canonicalHello('room_a', 'web', 'nonce_1'));
    const mac2 = await hmacSha256Hex(SESSION_KEY, canonicalHello('room_a', 'web', 'nonce_1'));
    expect(mac1).toMatch(/^[0-9a-f]{64}$/);
    expect(constantTimeEqual(mac1, mac2)).toBe(true);
    expect(
      canonicalAppearance('r1', {
        language: 'zh-cn',
        themeMode: 'system',
        effectiveDark: false,
        brandHex: '#22c55e',
        title: '小雨课程表',
      })
    ).toBe('ap\nr1\nzh-cn\nsystem\n0\n#22c55e\n小雨课程表');
    expect(canonicalTransfer('h2w', 'r1', 'id1', 'req1', 'image', 'a.png', 'image/png', 12, 1, 'h')).toContain(
      'h2w\nr1\nid1\nreq1'
    );

    const frame = encodeChunkFrame('00112233445566778899aabbccddeeff', 3, PNG_SAMPLE);
    const parsed = decodeChunkFrame(frame);
    expect(parsed?.transferIdHex).toBe('00112233445566778899aabbccddeeff');
    expect(parsed?.chunkIndex).toBe(3);
    expect(Array.from(parsed?.payload ?? [])).toEqual(Array.from(PNG_SAMPLE));
    expect(hasValidImageMagic(PNG_SAMPLE)).toBe(true);
    expect(hasValidDocumentMagic(XLSX_SAMPLE, 'grades.xlsx')).toBe(true);
    expect(hasValidDocumentMagic(PNG_SAMPLE, 'grades.xlsx')).toBe(false);
  });

  it('skips Web ThemeTransitionOverlay and updates theme-color meta inside MiniProgram', () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 MicroMessenger/8.0 miniProgram',
    });
    const meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    meta.setAttribute('content', '#ffffff');
    document.head.appendChild(meta);

    setActivePinia(createPinia());
    const settingsStore = useSettingsStore();
    settingsStore.setTheme('light');
    expect(meta.getAttribute('content')).toBe('#ffffff');

    settingsStore.setTheme('dark');
    expect(settingsStore.themeTransition.active).toBe(false);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(meta.getAttribute('content')).toBe('#000000');

    meta.remove();
  });

  it('hides community action links and copies OSS URLs on click inside MiniProgram AboutPane', async () => {
    const mountAbout = (userAgent: string) => {
      const writeText = vi.fn(async () => undefined);
      vi.stubGlobal('navigator', { userAgent, clipboard: { writeText } });
      const root = document.createElement('div');
      document.body.appendChild(root);
      const i18n = createI18n({
        legacy: false,
        locale: 'zh-cn',
        messages: { 'zh-cn': zhCnMessages },
      });
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/onboarding', component: { template: '<div />' } }],
      });
      const app = createApp(AboutPane);
      app.use(i18n);
      app.use(router);
      app.mount(root);
      return {
        root,
        writeText,
        unmount: () => {
          app.unmount();
          root.remove();
        },
      };
    };

    const web = mountAbout('Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36');
    try {
      expect(web.root.querySelectorAll('.community-strip')).toHaveLength(4);
      const webCommunityAnchors = web.root.querySelectorAll('.community-strip a.pill-btn');
      expect(webCommunityAnchors).toHaveLength(3);
      const firstWebOss = web.root.querySelector('.oss-cell') as HTMLAnchorElement;
      expect(firstWebOss.getAttribute('href')).toBe('https://vuejs.org');
      expect(firstWebOss.getAttribute('target')).toBe('_blank');
      expect(firstWebOss.querySelector('i.ri-arrow-right-up-line.oss-arrow')).toBeTruthy();
    } finally {
      web.unmount();
    }

    const mpNavUrls: string[] = [];
    (window as unknown as { WeixinJSBridge?: unknown }).WeixinJSBridge = {
      invoke: vi.fn(
        (
          _api: string,
          payload: { name: string; arg: { url?: string } },
          cb?: (res?: { errMsg?: string }) => void
        ) => {
          if (payload.name === 'navigateTo' && payload.arg?.url) {
            mpNavUrls.push(payload.arg.url);
          }
          cb?.({ errMsg: 'invokeMiniProgramAPI:ok' });
        }
      ),
    };

    const mp = mountAbout('Mozilla/5.0 MicroMessenger/8.0 miniProgram');
    try {
      const mpStrips = mp.root.querySelectorAll('.community-strip');
      expect(mpStrips).toHaveLength(5);
      expect(mpStrips[4]!.textContent).toContain('分享朋友圈');
      expect(mp.root.querySelectorAll('.community-strip a.pill-btn')).toHaveLength(0);
      expect(mp.root.querySelectorAll('.community-strip .community-actions button')).toHaveLength(5);

      const momentsBtn = mpStrips[4]!.querySelector('button') as HTMLButtonElement;
      momentsBtn.click();
      await vi.waitFor(() => {
        expect(mpNavUrls).toHaveLength(1);
        expect(mpNavUrls[0]).toMatch(/^\/pages\/moments\/moments(\?|$)/);
      });

      const firstMpOss = mp.root.querySelector('.oss-cell') as HTMLAnchorElement;
      expect(firstMpOss.getAttribute('href')).toBeNull();
      expect(firstMpOss.getAttribute('target')).toBeNull();
      expect(firstMpOss.getAttribute('role')).toBe('button');
      expect(firstMpOss.querySelector('i.ri-arrow-right-up-line.oss-arrow')).toBeTruthy();

      firstMpOss.click();
      await vi.waitFor(() => {
        expect(mp.writeText).toHaveBeenCalledWith('https://vuejs.org');
      });
    } finally {
      mp.unmount();
      delete (window as unknown as { WeixinJSBridge?: unknown }).WeixinJSBridge;
    }
  });

  it('reprovisions bridge on wall-clock idle expiry and pre-act connection failure', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T03:00:00Z'));
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 MicroMessenger/8.0 miniProgram',
    });
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);

    const navUrls: string[] = [];
    (window as unknown as { WeixinJSBridge?: unknown }).WeixinJSBridge = {
      invoke: vi.fn(
        (
          _api: string,
          payload: { name: string; arg: { url?: string } },
          cb?: (res?: { errMsg?: string }) => void
        ) => {
          if (payload.name === 'navigateTo' && payload.arg?.url) {
            navUrls.push(payload.arg.url);
          }
          cb?.({ errMsg: 'invokeMiniProgramAPI:ok' });
        }
      ),
    };

    let roomSeq = 0;
    const deletedRooms: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        const method = String(init?.method || 'GET').toUpperCase();
        if (method === 'POST' && input.includes('/api/v1/miniapp/bridge/session')) {
          roomSeq += 1;
          return new Response(
            JSON.stringify({
              code: 'OK',
              data: {
                roomId: `room_reprov_${roomSeq}`,
                hostToken: 'host_token_1234567890abcdef',
                webToken: 'web_token_1234567890abcdef',
                closeToken: `close_token_${roomSeq}`,
                sessionKey: SESSION_KEY,
                wsUrl: 'wss://repeater.pylin.cn/ws',
                expiresIdleSeconds: 180,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (method === 'DELETE' && input.includes('/api/v1/miniapp/bridge/session')) {
          deletedRooms.push(String(init?.body || ''));
          return new Response(JSON.stringify({ code: 'OK' }), { status: 200 });
        }
        return new Response('not found', { status: 404 });
      })
    );

    initHostBridge();
    __setMiniappIdleTimeoutForTest(60_000);

    // 1. Provision initial room and complete handshake
    const scan1 = hostBridge.scanQr();
    for (let i = 0; i < 20 && FakeWebSocket.instances.length < 1; i += 1) {
      await vi.advanceTimersByTimeAsync(10);
    }
    const ws1 = FakeWebSocket.instances[0]!;
    ws1.emitOpen();
    for (let i = 0; i < 20 && ws1.sent.length === 0; i += 1) {
      await vi.advanceTimersByTimeAsync(10);
    }
    const hello1 = JSON.parse(String(ws1.sent[0])) as { nonce: string };
    const ack1 = await hmacSha256Hex(
      SESSION_KEY,
      canonicalHelloAck('room_reprov_1', 'host', hello1.nonce)
    );
    ws1.emitMessage(
      JSON.stringify({ v: 2, type: 'hello_ack', role: 'host', nonce: hello1.nonce, mac: ack1 })
    );
    for (let i = 0; i < 20 && !__isMiniappRuntimeReadyForTest(); i += 1) {
      await vi.advanceTimersByTimeAsync(10);
    }
    const req1 = ws1.sent
      .filter((s): s is string => typeof s === 'string')
      .map((s) => JSON.parse(s) as { type: string; reqId?: string })
      .find((m) => m.type === 'req_scan_qr')!;
    const qrMac1 = await hmacSha256Hex(
      SESSION_KEY,
      canonicalQrResult('room_reprov_1', req1.reqId!, 'QR1')
    );
    ws1.emitMessage(
      JSON.stringify({ v: 2, type: 'scan_qr_result', reqId: req1.reqId, rawValue: 'QR1', mac: qrMac1 })
    );
    expect(await scan1).toEqual({ status: 'ok', rawValue: 'QR1' });

    // 2. Simulate OS suspending timers while wall clock jumps past idleTimeoutMs
    vi.setSystemTime(new Date('2026-12-06T03:02:00Z'));
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(__isMiniappRuntimeReadyForTest()).toBe(false);
    expect(deletedRooms.some((b) => b.includes('room_reprov_1'))).toBe(true);

    // 3. Next action automatically provisions a fresh relay room instead of reusing the dead one
    const navCountBeforeReprov = navUrls.length;
    const scan2 = hostBridge.scanQr();
    for (let i = 0; i < 20 && FakeWebSocket.instances.length < 2; i += 1) {
      await vi.advanceTimersByTimeAsync(10);
    }
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(navUrls.slice(navCountBeforeReprov).some((u) => u.includes('mode=relay') && u.includes('room_reprov_2'))).toBe(true);

    const ws2 = FakeWebSocket.instances[1]!;
    ws2.emitOpen();
    for (let i = 0; i < 20 && ws2.sent.length === 0; i += 1) {
      await vi.advanceTimersByTimeAsync(10);
    }
    const hello2 = JSON.parse(String(ws2.sent[0])) as { nonce: string };
    const ack2 = await hmacSha256Hex(
      SESSION_KEY,
      canonicalHelloAck('room_reprov_2', 'host', hello2.nonce)
    );
    ws2.emitMessage(
      JSON.stringify({ v: 2, type: 'hello_ack', role: 'host', nonce: hello2.nonce, mac: ack2 })
    );
    for (let i = 0; i < 20 && !__isMiniappRuntimeReadyForTest(); i += 1) {
      await vi.advanceTimersByTimeAsync(10);
    }
    const req2 = ws2.sent
      .filter((s): s is string => typeof s === 'string')
      .map((s) => JSON.parse(s) as { type: string; reqId?: string })
      .find((m) => m.type === 'req_scan_qr')!;
    const qrMac2 = await hmacSha256Hex(
      SESSION_KEY,
      canonicalQrResult('room_reprov_2', req2.reqId!, 'QR2')
    );
    ws2.emitMessage(
      JSON.stringify({ v: 2, type: 'scan_qr_result', reqId: req2.reqId, rawValue: 'QR2', mac: qrMac2 })
    );
    expect(await scan2).toEqual({ status: 'ok', rawValue: 'QR2' });

    // 4. If an unready socket stalls past ensureConnected(4000), ensureBridgeRuntime reprovisions instead of jumping to mode=act
    ws2.readyState = FakeWebSocket.CLOSED;
    ws2.close(1006);
    const navCountBeforeStall = navUrls.length;
    const scan3 = hostBridge.scanQr();
    await vi.advanceTimersByTimeAsync(4100);
    for (let i = 0; i < 20 && FakeWebSocket.instances.length < 4; i += 1) {
      await vi.advanceTimersByTimeAsync(10);
    }
    expect(navUrls.slice(navCountBeforeStall).some((u) => u.includes('mode=act'))).toBe(false);
    expect(navUrls.slice(navCountBeforeStall).some((u) => u.includes('mode=relay') && u.includes('room_reprov_3'))).toBe(true);
    const ws3 = FakeWebSocket.instances.at(-1)!;
    ws3.emitOpen();
    for (let i = 0; i < 20 && ws3.sent.length === 0; i += 1) {
      await vi.advanceTimersByTimeAsync(10);
    }
    const hello3 = JSON.parse(String(ws3.sent[0])) as { nonce: string };
    const ack3 = await hmacSha256Hex(
      SESSION_KEY,
      canonicalHelloAck('room_reprov_3', 'host', hello3.nonce)
    );
    ws3.emitMessage(
      JSON.stringify({ v: 2, type: 'hello_ack', role: 'host', nonce: hello3.nonce, mac: ack3 })
    );
    for (let i = 0; i < 20 && !__isMiniappRuntimeReadyForTest(); i += 1) {
      await vi.advanceTimersByTimeAsync(10);
    }
    const req3 = ws3.sent
      .filter((s): s is string => typeof s === 'string')
      .map((s) => JSON.parse(s) as { type: string; reqId?: string })
      .find((m) => m.type === 'req_scan_qr')!;
    const qrMac3 = await hmacSha256Hex(
      SESSION_KEY,
      canonicalQrResult('room_reprov_3', req3.reqId!, 'QR3')
    );
    ws3.emitMessage(
      JSON.stringify({ v: 2, type: 'scan_qr_result', reqId: req3.reqId, rawValue: 'QR3', mac: qrMac3 })
    );
    expect(await scan3).toEqual({ status: 'ok', rawValue: 'QR3' });

    delete (window as unknown as { WeixinJSBridge?: unknown }).WeixinJSBridge;
  });

  it('handles miniapp pickFile (JSON payload, cancel, error, and kind mismatch)', async () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 MicroMessenger/8.0 miniProgram',
    });
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);

    const navUrls: string[] = [];
    (window as unknown as { WeixinJSBridge?: unknown }).WeixinJSBridge = {
      invoke: vi.fn(
        (
          _api: string,
          payload: { name: string; arg: { url?: string } },
          cb?: (res?: { errMsg?: string }) => void
        ) => {
          if (payload.name === 'navigateTo' && payload.arg?.url) {
            navUrls.push(payload.arg.url);
          }
          cb?.({ errMsg: 'invokeMiniProgramAPI:ok' });
        }
      ),
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        const method = String(init?.method || 'GET').toUpperCase();
        if (method === 'POST' && input.includes('/api/v1/miniapp/bridge/session')) {
          return new Response(
            JSON.stringify({
              code: 'OK',
              data: {
                roomId: 'room_pick_file_1',
                hostToken: 'host_token_1234567890abcdef',
                webToken: 'web_token_1234567890abcdef',
                closeToken: 'close_token_file_1',
                sessionKey: SESSION_KEY,
                wsUrl: 'wss://repeater.pylin.cn/ws',
                expiresIdleSeconds: 180,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ code: 'OK' }), { status: 200 });
      })
    );

    initHostBridge();

    // 1. Successful JSON file transfer via req_pick_file + upload_offer(kind='file')
    const pick1Promise = hostBridge.pickFile({
      maxBytes: 5 * 1024 * 1024,
      extensions: ['.JSON', 'json'],
    });

    await vi.waitFor(() => {
      expect(FakeWebSocket.instances).toHaveLength(1);
    });
    expect(navUrls.some((u) => u.includes('/pages/bridge/bridge?mode=relay&act=pick_file'))).toBe(
      true
    );

    const ws = FakeWebSocket.instances[0]!;
    ws.emitOpen();
    await vi.waitFor(() => {
      expect(ws.sent.length).toBeGreaterThanOrEqual(1);
    });

    const helloWeb = JSON.parse(String(ws.sent[0])) as { nonce: string };
    const ackMac = await hmacSha256Hex(
      SESSION_KEY,
      canonicalHelloAck('room_pick_file_1', 'host', helloWeb.nonce)
    );
    ws.emitMessage(
      JSON.stringify({ v: 2, type: 'hello_ack', role: 'host', nonce: helloWeb.nonce, mac: ackMac })
    );

    let req1: { reqId: string; maxBytes?: number; extensions?: string[] } | undefined;
    await vi.waitFor(() => {
      req1 = ws.sent
        .filter((s): s is string => typeof s === 'string')
        .map((s) => JSON.parse(s) as { type: string; reqId?: string; maxBytes?: number; extensions?: string[] })
        .find((m) => m.type === 'req_pick_file') as
        | { reqId: string; maxBytes?: number; extensions?: string[] }
        | undefined;
      expect(req1).toBeTruthy();
    });
    expect(req1!.maxBytes).toBe(5 * 1024 * 1024);
    expect(req1!.extensions).toEqual(['json']);

    const jsonBytes = new TextEncoder().encode('{"schema":"xykcb.local-account.v1"}');
    const jsonSha256 = await sha256Hex(jsonBytes);
    const txId = '00112233445566778899aabbccddeeff';
    const offerMac = await hmacSha256Hex(
      SESSION_KEY,
      canonicalTransfer(
        'h2w',
        'room_pick_file_1',
        txId,
        req1!.reqId,
        'file',
        'schedule.json',
        'application/json',
        jsonBytes.byteLength,
        1,
        jsonSha256
      )
    );
    const offerJson = JSON.stringify({
      v: 2,
      type: 'upload_offer',
      reqId: req1!.reqId,
      id: txId,
      kind: 'file',
      filename: 'schedule.json',
      mime: 'application/json',
      size: jsonBytes.byteLength,
      chunkSize: 131072,
      totalChunks: 1,
      sha256: jsonSha256,
      mac: offerMac,
    });
    ws.emitMessage(offerJson);
    // Duplicate upload_offer with the same id must be ignored
    ws.emitMessage(offerJson);

    await vi.waitFor(() => {
      const ackMsgs = ws.sent
        .filter((s): s is string => typeof s === 'string')
        .map((s) => JSON.parse(s) as { type: string; id?: string })
        .filter((m) => m.type === 'upload_ack' && m.id === txId);
      expect(ackMsgs).toHaveLength(1);
    });

    const chunkFrame = encodeChunkFrame(txId, 0, jsonBytes);
    ws.emitMessage(
      chunkFrame.buffer.slice(
        chunkFrame.byteOffset,
        chunkFrame.byteOffset + chunkFrame.byteLength
      ) as ArrayBuffer
    );

    const pick1Res = await pick1Promise;
    expect(pick1Res.status).toBe('ok');
    if (pick1Res.status === 'ok') {
      expect(pick1Res.file.name).toBe('schedule.json');
      expect(pick1Res.file.type).toBe('application/json');
      expect(await pick1Res.file.text()).toBe('{"schema":"xykcb.local-account.v1"}');
    }
    await vi.waitFor(() => {
      const doneMsg = ws.sent
        .filter((s): s is string => typeof s === 'string')
        .map((s) => JSON.parse(s) as { type: string; id?: string; ok?: boolean })
        .find((m) => m.type === 'upload_done' && m.id === txId);
      expect(doneMsg?.ok).toBe(true);
    });

    // 2. Cancel response & maxBytes capped at 50 MB
    const pick2Promise = hostBridge.pickFile({ maxBytes: 100 * 1024 * 1024, extensions: ['json'] });
    let req2: { reqId: string; maxBytes?: number } | undefined;
    await vi.waitFor(() => {
      const msgs = ws.sent
        .filter((s): s is string => typeof s === 'string')
        .map((s) => JSON.parse(s) as { type: string; reqId?: string; maxBytes?: number })
        .filter((m) => m.type === 'req_pick_file');
      expect(msgs).toHaveLength(2);
      req2 = msgs[1] as { reqId: string; maxBytes?: number };
    });
    expect(req2!.maxBytes).toBe(50 * 1024 * 1024);
    ws.emitMessage(JSON.stringify({ v: 2, type: 'req_pick_file_cancel', reqId: req2!.reqId }));
    expect(await pick2Promise).toEqual({ status: 'cancel' });

    // 3. Error response
    const pick3Promise = hostBridge.pickFile({ extensions: ['json'] });
    let req3: { reqId: string } | undefined;
    await vi.waitFor(() => {
      const msgs = ws.sent
        .filter((s): s is string => typeof s === 'string')
        .map((s) => JSON.parse(s) as { type: string; reqId?: string })
        .filter((m) => m.type === 'req_pick_file');
      expect(msgs).toHaveLength(3);
      req3 = msgs[2] as { reqId: string };
    });
    ws.emitMessage(
      JSON.stringify({ v: 2, type: 'req_pick_file_error', reqId: req3!.reqId, message: 'FILE_TOO_LARGE' })
    );
    expect(await pick3Promise).toEqual({ status: 'error', message: 'FILE_TOO_LARGE' });

    // 4. Reject upload_offer with mismatched kind='image' for a pickFile request
    const pick4Promise = hostBridge.pickFile({ extensions: ['json'] });
    let req4: { reqId: string } | undefined;
    await vi.waitFor(() => {
      const msgs = ws.sent
        .filter((s): s is string => typeof s === 'string')
        .map((s) => JSON.parse(s) as { type: string; reqId?: string })
        .filter((m) => m.type === 'req_pick_file');
      expect(msgs).toHaveLength(4);
      req4 = msgs[3] as { reqId: string };
    });
    const tx4 = 'ffeeddccbbaa99887766554433221100';
    const pngSha = await sha256Hex(PNG_SAMPLE);
    const badMac = await hmacSha256Hex(
      SESSION_KEY,
      canonicalTransfer(
        'h2w',
        'room_pick_file_1',
        tx4,
        req4!.reqId,
        'image',
        'wallpaper.png',
        'image/png',
        PNG_SAMPLE.byteLength,
        1,
        pngSha
      )
    );
    ws.emitMessage(
      JSON.stringify({
        v: 2,
        type: 'upload_offer',
        reqId: req4!.reqId,
        id: tx4,
        kind: 'image',
        filename: 'wallpaper.png',
        mime: 'image/png',
        size: PNG_SAMPLE.byteLength,
        chunkSize: 131072,
        totalChunks: 1,
        sha256: pngSha,
        mac: badMac,
      })
    );
    expect(await pick4Promise).toEqual({ status: 'error', message: 'INTEGRITY_CHECK_FAILED' });

    delete (window as unknown as { WeixinJSBridge?: unknown }).WeixinJSBridge;
  });
});
