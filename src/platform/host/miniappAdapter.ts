import { isMiniProgramEnv } from './env';
import type {
  BridgeSessionConfig,
  HostAdapter,
  HostAppearancePayload,
  HostCapabilities,
  PickFileOptions,
  PickFileResult,
  PickImageResult,
  SaveFileOptions,
  SaveFileResult,
  ScanQrResult,
} from './types';

interface WeixinJSBridgeApi {
  invoke?: (
    api: string,
    payload: Record<string, unknown>,
    cb?: (res?: { errMsg?: string }) => void
  ) => void;
}

interface ProvisionResponsePayload {
  roomId?: string;
  hostToken?: string;
  webToken?: string;
  closeToken?: string;
  sessionKey?: string;
  wsUrl?: string;
  expiresIdleSeconds?: number;
}

type BridgeActionIntent = 'save_doc' | 'save_image' | 'pick_image' | 'pick_file' | 'scan_qr';

const DEFAULT_API_BASE_URL = 'https://xykcb-server.pylin.cn';
const MINIAPP_CAPS: HostCapabilities = {
  openAppSettings: false,
  nativeSaveFile: true,
  nativePickImage: true,
  nativePickFile: true,
  nativeScanQr: true,
  shareTimeline: true,
  stayInShellOnRevoke: true,
};

let initialApTuple = '';
let pendingAppearance: HostAppearancePayload | null = null;
let appearanceFlushScheduled = false;
let lastSyncedAppearanceSig = '';
let lastSyncedVisualNavSig = '';
let lastSyncedDark: boolean | undefined;
let lastSyncedLang: string | undefined;
let lastAppearanceTs = 0;
let pagehideBound = false;
let idleTimeoutOverrideMs: number | undefined;
let weixinBridgePromise: Promise<WeixinJSBridgeApi | null> | null = null;
let sessionConfig: BridgeSessionConfig | null = null;
let runtimeInstance: import('../miniappBridgeRuntime').MiniappBridgeRuntime | null = null;
let provisionPromise: Promise<import('../miniappBridgeRuntime').MiniappBridgeRuntime | null> | null =
  null;

function nextAppearanceTs(): number {
  lastAppearanceTs = Math.max(Date.now(), lastAppearanceTs + 1);
  return lastAppearanceTs;
}

function getApiBaseUrl(): string {
  const env = typeof import.meta !== 'undefined' ? import.meta.env : undefined;
  const configured = (env?.VITE_API_BASE_URL as string | undefined)?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (env?.DEV && String(env?.VITE_DEV_PROXY_TARGET || '').trim()) {
    return '';
  }
  return DEFAULT_API_BASE_URL;
}

function encodeQueryParams(entries: Array<[string, string | undefined | null]>): string {
  const parts: string[] = [];
  for (const [k, v] of entries) {
    if (v === undefined || v === null) continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.join('&');
}

function isValidWsUrl(raw: string): boolean {
  if (/^wss:\/\/[^/\s?#]+/i.test(raw)) return true;
  if (/^ws:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(raw)) return true;
  return false;
}

function isValidSessionConfig(cfg: Partial<BridgeSessionConfig>): cfg is BridgeSessionConfig {
  return Boolean(
    typeof cfg.roomId === 'string' &&
      /^[a-zA-Z0-9_-]{4,128}$/.test(cfg.roomId) &&
      typeof cfg.token === 'string' &&
      cfg.token.length >= 16 &&
      cfg.token.length <= 256 &&
      typeof cfg.wsUrl === 'string' &&
      isValidWsUrl(cfg.wsUrl) &&
      typeof cfg.sessionKey === 'string' &&
      cfg.sessionKey.length >= 32 &&
      cfg.sessionKey.length <= 256
  );
}

function appearanceCoreTuple(language: string, themeMode: string, effectiveDark: boolean): string {
  return `${language}|${themeMode}|${effectiveDark ? '1' : '0'}`;
}

function appearanceSyncSig(p: HostAppearancePayload): string {
  return `${appearanceCoreTuple(p.language, p.themeMode, p.effectiveDark)}|${p.brandHex}|${p.title}`;
}

function appearanceVisualNavSig(p: HostAppearancePayload): string {
  return `${p.effectiveDark ? '1' : '0'}|${p.language}|${p.title}`;
}

function getWeixinJSBridge(): WeixinJSBridgeApi | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { WeixinJSBridge?: WeixinJSBridgeApi };
  return typeof w.WeixinJSBridge?.invoke === 'function' ? w.WeixinJSBridge : null;
}

function waitForWeixinJSBridge(timeoutMs = 3000): Promise<WeixinJSBridgeApi | null> {
  const ready = getWeixinJSBridge();
  if (ready) return Promise.resolve(ready);
  if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
    return Promise.resolve(null);
  }
  if (weixinBridgePromise) return weixinBridgePromise;
  weixinBridgePromise = new Promise<WeixinJSBridgeApi | null>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      document.removeEventListener('WeixinJSBridgeReady', finish);
      weixinBridgePromise = null;
      resolve(getWeixinJSBridge());
    };
    const timer = setTimeout(finish, timeoutMs);
    document.addEventListener('WeixinJSBridgeReady', finish, { once: true });
  });
  return weixinBridgePromise;
}

async function invokeMiniProgramNavigateTo(url: string): Promise<boolean> {
  const bridge = await waitForWeixinJSBridge();
  if (!bridge?.invoke) return false;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), 3000);
    try {
      bridge.invoke!('invokeMiniProgramAPI', { name: 'navigateTo', arg: { url } }, (res) => {
        const errMsg = String(res?.errMsg || '').toLowerCase();
        done(!errMsg.includes('fail'));
      });
    } catch {
      done(false);
    }
  });
}

async function postMiniProgramMessage(data: Record<string, unknown>): Promise<void> {
  const bridge = await waitForWeixinJSBridge();
  if (!bridge?.invoke) return;
  try {
    bridge.invoke('invokeMiniProgramAPI', {
      name: 'postMessage',
      arg: { data },
    });
  } catch {
    // ignore passive message failures
  }
}

function buildAppearanceQuery(
  ap: HostAppearancePayload,
  act?: 'theme' | 'lang',
  ts?: number
): string {
  return encodeQueryParams([
    ...(act ? ([['act', act]] as Array<[string, string]>) : []),
    ['lang', ap.language],
    ['tm', ap.themeMode],
    ['dk', ap.effectiveDark ? '1' : '0'],
    ['bg', ap.brandHex],
    ['title', ap.title],
    ['anim', ap.animated ? '1' : '0'],
    ...(ts && ts > 0 ? ([['ts', String(ts)]] as Array<[string, string]>) : []),
  ]);
}

function buildPendingAppearanceEntries(): Array<[string, string]> {
  if (!pendingAppearance) return [];
  return [
    ['lang', pendingAppearance.language],
    ['tm', pendingAppearance.themeMode],
    ['dk', pendingAppearance.effectiveDark ? '1' : '0'],
    ['bg', pendingAppearance.brandHex],
    ['title', pendingAppearance.title],
    ...(lastAppearanceTs > 0 ? ([['ts', String(lastAppearanceTs)]] as Array<[string, string]>) : []),
  ];
}

function deleteBridgeSessionBestEffort(roomId?: string, closeToken?: string): void {
  if (!roomId || !closeToken || typeof fetch !== 'function') return;
  const url = `${getApiBaseUrl()}/api/v1/miniapp/bridge/session`;
  try {
    void fetch(url, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId, closeToken }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // ignore best-effort cleanup errors
  }
}

function releaseActiveRuntime(options: { deleteRemote: boolean }): void {
  const prevCfg = sessionConfig;
  const prevRt = runtimeInstance;
  runtimeInstance = null;
  sessionConfig = null;
  prevRt?.destroy();
  if (options.deleteRemote && prevCfg?.roomId && prevCfg?.closeToken) {
    deleteBridgeSessionBestEffort(prevCfg.roomId, prevCfg.closeToken);
  }
}

function bindPageHideCleanup(): void {
  if (pagehideBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return;
  }
  pagehideBound = true;
  window.addEventListener('pagehide', () => {
    if (sessionConfig?.closeToken) {
      releaseActiveRuntime({ deleteRemote: true });
    }
  });
}

function resolveEffectiveIdleTimeoutMs(expiresIdleSeconds?: number): number | undefined {
  if (idleTimeoutOverrideMs !== undefined) return idleTimeoutOverrideMs;
  if (typeof expiresIdleSeconds === 'number' && Number.isFinite(expiresIdleSeconds) && expiresIdleSeconds > 0) {
    return Math.min(120_000, Math.max(30_000, Math.round((expiresIdleSeconds - 15) * 1000)));
  }
  return undefined;
}

async function provisionRuntime(
  act: BridgeActionIntent
): Promise<import('../miniappBridgeRuntime').MiniappBridgeRuntime | null> {
  if (!isMiniProgramEnv()) return null;
  if (provisionPromise) return provisionPromise;
  if (runtimeInstance && !runtimeInstance.isTerminated()) return runtimeInstance;

  const task = (async (): Promise<
    import('../miniappBridgeRuntime').MiniappBridgeRuntime | null
  > => {
    if (typeof fetch !== 'function') return null;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 35000) : null;

    let payload: ProvisionResponsePayload | null = null;
    try {
      const resp = await fetch(`${getApiBaseUrl()}/api/v1/miniapp/bridge/session`, {
        method: 'POST',
        signal: controller?.signal,
      });
      if (!resp.ok) return null;
      const body = (await resp.json()) as {
        code?: string;
        data?: ProvisionResponsePayload;
      };
      if (body?.code !== 'OK' || !body.data) return null;
      payload = body.data;
    } catch {
      return null;
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
    }

    const roomId = typeof payload.roomId === 'string' ? payload.roomId.trim() : '';
    const hostToken = typeof payload.hostToken === 'string' ? payload.hostToken.trim() : '';
    const webToken = typeof payload.webToken === 'string' ? payload.webToken.trim() : '';
    const closeToken = typeof payload.closeToken === 'string' ? payload.closeToken.trim() : '';
    const sessionKey = typeof payload.sessionKey === 'string' ? payload.sessionKey.trim() : '';
    const wsUrl = typeof payload.wsUrl === 'string' ? payload.wsUrl.trim() : '';

    const webCfg: BridgeSessionConfig = {
      roomId,
      token: webToken,
      wsUrl,
      sessionKey,
      closeToken: closeToken || undefined,
    };
    if (!isValidSessionConfig(webCfg) || hostToken.length < 16 || hostToken.length > 256) {
      deleteBridgeSessionBestEffort(roomId, closeToken);
      return null;
    }

    let RuntimeCtor: typeof import('../miniappBridgeRuntime').MiniappBridgeRuntime;
    try {
      ({ MiniappBridgeRuntime: RuntimeCtor } = await import('../miniappBridgeRuntime'));
    } catch {
      deleteBridgeSessionBestEffort(roomId, closeToken);
      return null;
    }

    if (!isMiniProgramEnv()) {
      deleteBridgeSessionBestEffort(roomId, closeToken);
      return null;
    }

    const rt = new RuntimeCtor(webCfg, {
      idleTimeoutMs: resolveEffectiveIdleTimeoutMs(payload.expiresIdleSeconds),
      onSessionClosed: () => {
        if (runtimeInstance === rt) {
          releaseActiveRuntime({ deleteRemote: false });
        }
      },
      onIdleRelease: () => {
        if (runtimeInstance === rt) {
          releaseActiveRuntime({ deleteRemote: true });
        }
      },
    });
    rt.start();
    if (pendingAppearance) {
      rt.setAppearance(pendingAppearance);
    }

    const navQuery = encodeQueryParams([
      ['mode', 'relay'],
      ['act', act],
      ['r', roomId],
      ['t', hostToken],
      ['ws', wsUrl],
      ['k', sessionKey],
      ...(closeToken ? ([['c', closeToken]] as Array<[string, string]>) : []),
      ...(typeof payload.expiresIdleSeconds === 'number' &&
      Number.isFinite(payload.expiresIdleSeconds) &&
      payload.expiresIdleSeconds > 0
        ? ([['idle', String(Math.round(payload.expiresIdleSeconds))]] as Array<[string, string]>)
        : []),
      ...buildPendingAppearanceEntries(),
    ]);

    const navOk = await invokeMiniProgramNavigateTo(`/pages/bridge/bridge?${navQuery}`);
    if (!navOk || !isMiniProgramEnv()) {
      rt.destroy();
      deleteBridgeSessionBestEffort(roomId, closeToken);
      return null;
    }

    sessionConfig = webCfg;
    runtimeInstance = rt;
    bindPageHideCleanup();
    return rt;
  })();

  const wrapped = task.finally(() => {
    if (provisionPromise === wrapped) {
      provisionPromise = null;
    }
  });
  provisionPromise = wrapped;
  return wrapped;
}

async function ensureBridgeRuntime(
  act: BridgeActionIntent
): Promise<import('../miniappBridgeRuntime').MiniappBridgeRuntime | null> {
  if (!isMiniProgramEnv()) return null;
  if (runtimeInstance) {
    if (runtimeInstance.isTerminated() || runtimeInstance.isIdleExpired()) {
      releaseActiveRuntime({ deleteRemote: !runtimeInstance.isTerminated() });
    } else {
      const ready = runtimeInstance.isReady() ? true : await runtimeInstance.ensureConnected(4000);
      if (ready && runtimeInstance && !runtimeInstance.isTerminated() && !runtimeInstance.isIdleExpired()) {
        const actQuery = encodeQueryParams([
          ['mode', 'act'],
          ['act', act],
          ...buildPendingAppearanceEntries(),
        ]);
        await invokeMiniProgramNavigateTo(`/pages/bridge/bridge?${actQuery}`);
        return runtimeInstance;
      }
      releaseActiveRuntime({ deleteRemote: false });
    }
  }
  return provisionRuntime(act);
}

export function setInitialApTuple(tuple: string): void {
  initialApTuple = tuple;
}

export function setMiniappIdleTimeoutForTest(ms: number | undefined): void {
  idleTimeoutOverrideMs = ms;
}

export function isMiniappRuntimeReady(): boolean {
  return Boolean(runtimeInstance?.isReady());
}

export function createMiniappAdapter(): HostAdapter {
  return {
    env: 'miniprogram',
    capabilities: MINIAPP_CAPS,
    init() {},
    syncAppearance(payload: HostAppearancePayload) {
      pendingAppearance = { ...payload };
      if (!isMiniProgramEnv() || appearanceFlushScheduled) return;
      appearanceFlushScheduled = true;
      queueMicrotask(() => {
        appearanceFlushScheduled = false;
        const latest = pendingAppearance;
        if (!latest || !isMiniProgramEnv()) return;

        const coreTuple = appearanceCoreTuple(
          latest.language,
          latest.themeMode,
          latest.effectiveDark
        );
        const fullSig = appearanceSyncSig(latest);
        const visualNavSig = appearanceVisualNavSig(latest);

        if (!lastSyncedAppearanceSig && initialApTuple && initialApTuple === coreTuple) {
          lastSyncedAppearanceSig = fullSig;
          lastSyncedVisualNavSig = visualNavSig;
          lastSyncedDark = latest.effectiveDark;
          lastSyncedLang = latest.language;
          return;
        }
        if (fullSig === lastSyncedAppearanceSig) return;

        const prevVisualNavSig = lastSyncedVisualNavSig;
        const prevDark = lastSyncedDark;
        const prevLang = lastSyncedLang;
        lastSyncedAppearanceSig = fullSig;
        lastSyncedVisualNavSig = visualNavSig;
        lastSyncedDark = latest.effectiveDark;
        lastSyncedLang = latest.language;
        initialApTuple = coreTuple;

        const ts = nextAppearanceTs();
        const needsVisualNav = visualNavSig !== prevVisualNavSig;
        void postMiniProgramMessage({ type: 'appearance_sync', ...latest, ts });

        if (needsVisualNav) {
          if (runtimeInstance && !runtimeInstance.isTerminated()) {
            runtimeInstance.setAppearance(latest, { sendNow: false, ts });
          }
          const apAct: 'theme' | 'lang' =
            prevDark !== undefined
              ? prevDark !== latest.effectiveDark
                ? 'theme'
                : 'lang'
              : prevLang !== undefined && prevLang !== latest.language
                ? 'lang'
                : 'theme';
          void invokeMiniProgramNavigateTo(
            `/pages/bridge/bridge?mode=ap&${buildAppearanceQuery(latest, apAct, ts)}`
          );
          return;
        }

        if (runtimeInstance && !runtimeInstance.isTerminated()) {
          runtimeInstance.setAppearance(latest, { sendNow: true, ts });
        }
      });
    },
    async saveFile(
      blob: Blob,
      filename: string,
      options: SaveFileOptions
    ): Promise<SaveFileResult> {
      const act: BridgeActionIntent = options.kind === 'image' ? 'save_image' : 'save_doc';
      const rt = await ensureBridgeRuntime(act);
      if (!rt) return { ok: false, handledByHost: false, reason: 'NOT_CONFIGURED' };
      const res = await rt.saveFile(blob, filename, options.kind);
      return {
        ...res,
        handledByHost: options.kind === 'document' && res.ok,
      };
    },
    async pickImage(maxBytes?: number): Promise<PickImageResult> {
      const rt = await ensureBridgeRuntime('pick_image');
      if (!rt) return { status: 'error', message: 'NOT_CONFIGURED' };
      return rt.pickImage(maxBytes);
    },
    async pickFile(options?: PickFileOptions): Promise<PickFileResult> {
      const rt = await ensureBridgeRuntime('pick_file');
      if (!rt) return { status: 'error', message: 'NOT_CONFIGURED' };
      return rt.pickFile(options);
    },
    async scanQr(): Promise<ScanQrResult> {
      const rt = await ensureBridgeRuntime('scan_qr');
      if (!rt) return { status: 'error', message: 'NOT_CONFIGURED' };
      return rt.scanQr();
    },
    async openShareTimeline(): Promise<boolean> {
      if (!isMiniProgramEnv()) return false;
      const query = encodeQueryParams(buildPendingAppearanceEntries());
      const url = query ? `/pages/moments/moments?${query}` : '/pages/moments/moments';
      return invokeMiniProgramNavigateTo(url);
    },
    openAppSettings() {
      return false;
    },
    checkAppUpdate() {
      return false;
    },
    joinQQGroup() {
      return false;
    },
    getAppInfo() {
      return null;
    },
    navigateAfterConsentRevoked() {
      window.location.replace('/onboarding');
    },
    resetForTest() {
      runtimeInstance?.destroy();
      runtimeInstance = null;
      provisionPromise = null;
      sessionConfig = null;
      initialApTuple = '';
      pendingAppearance = null;
      appearanceFlushScheduled = false;
      lastSyncedAppearanceSig = '';
      lastSyncedVisualNavSig = '';
      lastSyncedDark = undefined;
      lastSyncedLang = undefined;
      lastAppearanceTs = 0;
      pagehideBound = false;
      idleTimeoutOverrideMs = undefined;
      weixinBridgePromise = null;
    },
  };
}
