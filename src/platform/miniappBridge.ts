export interface MiniappAppearancePayload {
  language: string;
  themeMode: 'light' | 'dark' | 'system';
  effectiveDark: boolean;
  brandHex: string;
  title: string;
  animated: boolean;
}

export interface SaveFileResult {
  ok: boolean;
  action?: string;
  reason?: string;
}

export type PickImageResult =
  | { status: 'ok'; file: File }
  | { status: 'cancel' }
  | { status: 'error'; message: string };

export type ScanQrResult =
  | { status: 'ok'; rawValue: string }
  | { status: 'cancel' }
  | { status: 'error'; message: string };

export interface BridgeSessionConfig {
  roomId: string;
  token: string;
  wsUrl: string;
  sessionKey: string;
  closeToken?: string;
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

const DEFAULT_API_BASE_URL = 'https://xykcb-server.pylin.cn';
const JWEIXIN_SDK_URL = 'https://res.wx.qq.com/open/js/jweixin-1.6.0.js';
const SESSION_STORAGE_KEY = 'xykcb_miniapp_bridge_v2';
const HOST_CAPABLE_STORAGE_KEY = 'xykcb_miniapp_host_v2';

let initialized = false;
let hostOnDemandCapable = false;
let sessionConfig: BridgeSessionConfig | null = null;
let runtimeInstance: import('./miniappBridgeRuntime').MiniappBridgeRuntime | null = null;
let runtimePromise: Promise<import('./miniappBridgeRuntime').MiniappBridgeRuntime | null> | null = null;
let provisionPromise: Promise<import('./miniappBridgeRuntime').MiniappBridgeRuntime | null> | null = null;
let jweixinLoadPromise: Promise<boolean> | null = null;
let pendingAppearance: MiniappAppearancePayload | null = null;
let appearanceFlushScheduled = false;
let lastHostAppearanceTuple = '';
let lastSyncedAppearanceSig = '';
let pagehideBound = false;
let idleTimeoutOverrideMs: number | undefined;

export function isMiniProgramEnv(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /miniProgram/i.test(navigator.userAgent || '');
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

function isValidConfig(cfg: Partial<BridgeSessionConfig>): cfg is BridgeSessionConfig {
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

function readStoredFlag(key: string): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeStoredFlag(key: string, enabled: boolean): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    if (enabled) sessionStorage.setItem(key, '1');
    else sessionStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

function readStoredSession(): BridgeSessionConfig | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BridgeSessionConfig>;
    return isValidConfig(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredSession(cfg: BridgeSessionConfig | null): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    if (cfg) sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(cfg));
    else sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function appearanceCoreTuple(
  language: string,
  themeMode: string,
  effectiveDark: boolean
): string {
  return `${language}|${themeMode}|${effectiveDark ? '1' : '0'}`;
}

function appearanceSyncSig(p: MiniappAppearancePayload): string {
  return `${appearanceCoreTuple(p.language, p.themeMode, p.effectiveDark)}|${p.title}`;
}

function extractAndScrubUrlParams(): {
  legacySession: BridgeSessionConfig | null;
  onDemandHost: boolean;
  initialTuple: string;
} {
  const empty = { legacySession: null, onDemandHost: false, initialTuple: '' };
  if (typeof window === 'undefined') return empty;
  let parsed: URL;
  try {
    parsed = new URL(window.location.href);
  } catch {
    return empty;
  }
  const paramKeys = ['_mb', '_mb_lang', '_mb_tm', '_mb_dk', '_mb_r', '_mb_t', '_mb_ws', '_mb_k'];
  if (!paramKeys.some((k) => parsed.searchParams.has(k))) return empty;

  const mbMode = (parsed.searchParams.get('_mb') || '').trim();
  const lang = (parsed.searchParams.get('_mb_lang') || '').trim();
  const tm = (parsed.searchParams.get('_mb_tm') || '').trim();
  const dk = (parsed.searchParams.get('_mb_dk') || '').trim();
  const initialTuple =
    lang && tm && (dk === '0' || dk === '1') ? appearanceCoreTuple(lang, tm, dk === '1') : '';

  const candidate: Partial<BridgeSessionConfig> = {
    roomId: (parsed.searchParams.get('_mb_r') || '').trim(),
    token: (parsed.searchParams.get('_mb_t') || '').trim(),
    wsUrl: (parsed.searchParams.get('_mb_ws') || '').trim(),
    sessionKey: (parsed.searchParams.get('_mb_k') || '').trim(),
  };

  for (const k of paramKeys) parsed.searchParams.delete(k);
  try {
    window.history.replaceState(
      window.history.state,
      '',
      `${parsed.pathname}${parsed.search}${parsed.hash}` || '/'
    );
  } catch {
    // ignore history restriction
  }

  if (mbMode === '2') {
    return { legacySession: null, onDemandHost: true, initialTuple };
  }
  return {
    legacySession: isValidConfig(candidate) ? candidate : null,
    onDemandHost: false,
    initialTuple,
  };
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

function releaseActiveRuntime(options: { clearStorage: boolean; deleteRemote: boolean }): void {
  const prevCfg = sessionConfig;
  const prevRt = runtimeInstance;
  runtimeInstance = null;
  runtimePromise = null;
  sessionConfig = null;
  if (options.clearStorage) writeStoredSession(null);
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
      releaseActiveRuntime({ clearStorage: true, deleteRemote: true });
    }
  });
}

function loadJWeixinSdk(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  const w = window as unknown as {
    wx?: { miniProgram?: { navigateTo?: unknown } };
    WeixinJSBridge?: { invoke?: unknown };
  };
  if (
    typeof w.wx?.miniProgram?.navigateTo === 'function' ||
    typeof w.WeixinJSBridge?.invoke === 'function'
  ) {
    return Promise.resolve(true);
  }
  if (jweixinLoadPromise) return jweixinLoadPromise;
  if (typeof document.createElement !== 'function' || !document.head) {
    return Promise.resolve(false);
  }

  const pending = new Promise<boolean>((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (!ok && jweixinLoadPromise === pending) {
        jweixinLoadPromise = null;
      }
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), 5000);
    const script = document.createElement('script');
    script.src = JWEIXIN_SDK_URL;
    script.async = true;
    script.onload = () => {
      clearTimeout(timer);
      done(true);
    };
    script.onerror = () => {
      clearTimeout(timer);
      done(false);
    };
    document.head.appendChild(script);
  });
  jweixinLoadPromise = pending;
  return pending;
}

async function invokeMiniProgramNavigateTo(url: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const getApis = () =>
    window as unknown as {
      wx?: {
        miniProgram?: {
          navigateTo?: (opts: {
            url: string;
            success?: () => void;
            fail?: () => void;
          }) => void;
        };
      };
      WeixinJSBridge?: {
        invoke?: (
          api: string,
          payload: Record<string, unknown>,
          cb?: (res?: { errMsg?: string }) => void
        ) => void;
      };
    };

  let apis = getApis();
  if (
    typeof apis.wx?.miniProgram?.navigateTo !== 'function' &&
    typeof apis.WeixinJSBridge?.invoke !== 'function'
  ) {
    await loadJWeixinSdk();
    apis = getApis();
  }

  if (typeof apis.wx?.miniProgram?.navigateTo === 'function') {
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
        apis.wx!.miniProgram!.navigateTo!({
          url,
          success: () => done(true),
          fail: () => done(false),
        });
      } catch {
        done(false);
      }
    });
  }

  if (typeof apis.WeixinJSBridge?.invoke === 'function') {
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
        apis.WeixinJSBridge!.invoke!(
          'invokeMiniProgramAPI',
          { name: 'navigateTo', arg: { url } },
          (res) => {
            const errMsg = String(res?.errMsg || '').toLowerCase();
            done(!errMsg.includes('fail'));
          }
        );
      } catch {
        done(false);
      }
    });
  }

  return false;
}

function postMiniProgramMessage(data: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  const apis = window as unknown as {
    wx?: { miniProgram?: { postMessage?: (opts: { data: unknown }) => void } };
    WeixinJSBridge?: {
      invoke?: (api: string, payload: Record<string, unknown>) => void;
    };
  };
  try {
    if (typeof apis.wx?.miniProgram?.postMessage === 'function') {
      apis.wx.miniProgram.postMessage({ data });
      return;
    }
    if (typeof apis.WeixinJSBridge?.invoke === 'function') {
      apis.WeixinJSBridge.invoke('invokeMiniProgramAPI', {
        name: 'postMessage',
        arg: { data },
      });
    }
  } catch {
    // ignore passive message failures
  }
}

function buildAppearanceQuery(ap: MiniappAppearancePayload): string {
  return encodeQueryParams([
    ['lang', ap.language],
    ['tm', ap.themeMode],
    ['dk', ap.effectiveDark ? '1' : '0'],
    ['bg', ap.brandHex],
    ['title', ap.title],
    ['anim', ap.animated ? '1' : '0'],
  ]);
}

function ensureLegacyRuntime(): Promise<import('./miniappBridgeRuntime').MiniappBridgeRuntime | null> {
  if (!isMiniappBridgeConfigured() || !sessionConfig) return Promise.resolve(null);
  if (runtimeInstance && !runtimeInstance.isTerminated()) return Promise.resolve(runtimeInstance);
  if (!runtimePromise) {
    const cfg = sessionConfig;
    const loading = import('./miniappBridgeRuntime')
      .then(({ MiniappBridgeRuntime }) => {
        if (sessionConfig !== cfg) return null;
        const rt = new MiniappBridgeRuntime(cfg, {
          idleTimeoutMs: idleTimeoutOverrideMs,
          onSessionClosed: (clearStorage) => {
            if (runtimeInstance === rt) {
              releaseActiveRuntime({ clearStorage, deleteRemote: false });
            }
          },
          onIdleRelease: () => {
            if (runtimeInstance === rt) {
              releaseActiveRuntime({ clearStorage: true, deleteRemote: Boolean(cfg.closeToken) });
            }
          },
        });
        runtimeInstance = rt;
        rt.start();
        if (pendingAppearance) rt.setAppearance(pendingAppearance);
        return rt;
      })
      .catch(() => null)
      .then((rt) => {
        if (!rt && runtimePromise === loading) {
          runtimePromise = null;
        }
        return rt;
      });
    runtimePromise = loading;
  }
  return runtimePromise;
}

function resolveEffectiveIdleTimeoutMs(expiresIdleSeconds?: number): number | undefined {
  if (idleTimeoutOverrideMs !== undefined) return idleTimeoutOverrideMs;
  if (typeof expiresIdleSeconds === 'number' && Number.isFinite(expiresIdleSeconds) && expiresIdleSeconds > 0) {
    return Math.min(120_000, Math.max(30_000, Math.round((expiresIdleSeconds - 15) * 1000)));
  }
  return undefined;
}

async function provisionOnDemandRuntime(): Promise<
  import('./miniappBridgeRuntime').MiniappBridgeRuntime | null
> {
  if (!isMiniappBridgeConfigured()) return null;
  if (provisionPromise) return provisionPromise;
  if (runtimeInstance && !runtimeInstance.isTerminated()) return runtimeInstance;
  if (sessionConfig) return ensureLegacyRuntime();
  if (!hostOnDemandCapable) return null;

  const task = (async (): Promise<
    import('./miniappBridgeRuntime').MiniappBridgeRuntime | null
  > => {
    if (typeof fetch !== 'function') return null;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 12000) : null;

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
    if (
      !isValidConfig(webCfg) ||
      hostToken.length < 16 ||
      hostToken.length > 256
    ) {
      deleteBridgeSessionBestEffort(roomId, closeToken);
      return null;
    }

    let RuntimeCtor: typeof import('./miniappBridgeRuntime').MiniappBridgeRuntime;
    try {
      ({ MiniappBridgeRuntime: RuntimeCtor } = await import('./miniappBridgeRuntime'));
    } catch {
      deleteBridgeSessionBestEffort(roomId, closeToken);
      return null;
    }

    if (!hostOnDemandCapable) {
      deleteBridgeSessionBestEffort(roomId, closeToken);
      return null;
    }

    const rt = new RuntimeCtor(webCfg, {
      idleTimeoutMs: resolveEffectiveIdleTimeoutMs(payload.expiresIdleSeconds),
      onSessionClosed: (clearStorage) => {
        if (runtimeInstance === rt) {
          releaseActiveRuntime({ clearStorage, deleteRemote: false });
        }
      },
      onIdleRelease: () => {
        if (runtimeInstance === rt) {
          releaseActiveRuntime({ clearStorage: true, deleteRemote: true });
        }
      },
    });
    rt.start();
    if (pendingAppearance) {
      rt.setAppearance(pendingAppearance);
    }

    const navQuery = encodeQueryParams([
      ['mode', 'relay'],
      ['r', roomId],
      ['t', hostToken],
      ['ws', wsUrl],
      ['k', sessionKey],
      ...(closeToken ? ([['c', closeToken]] as Array<[string, string]>) : []),
      ...(pendingAppearance
        ? ([
            ['lang', pendingAppearance.language],
            ['tm', pendingAppearance.themeMode],
            ['dk', pendingAppearance.effectiveDark ? '1' : '0'],
            ['bg', pendingAppearance.brandHex],
            ['title', pendingAppearance.title],
          ] as Array<[string, string]>)
        : []),
    ]);

    const navOk = await invokeMiniProgramNavigateTo(`/pages/bridge/bridge?${navQuery}`);
    if (!navOk || !hostOnDemandCapable) {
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

export function initMiniappBridge(): void {
  if (initialized) return;
  initialized = true;

  if (!isMiniProgramEnv()) {
    writeStoredSession(null);
    writeStoredFlag(HOST_CAPABLE_STORAGE_KEY, false);
    return;
  }

  const { legacySession, onDemandHost, initialTuple } = extractAndScrubUrlParams();
  if (onDemandHost) {
    hostOnDemandCapable = true;
    writeStoredFlag(HOST_CAPABLE_STORAGE_KEY, true);
    writeStoredSession(null);
    lastHostAppearanceTuple = initialTuple;
    return;
  }

  if (legacySession) {
    sessionConfig = legacySession;
    writeStoredSession(legacySession);
    void ensureLegacyRuntime();
    return;
  }

  hostOnDemandCapable = readStoredFlag(HOST_CAPABLE_STORAGE_KEY);
  sessionConfig = readStoredSession();
  if (sessionConfig) {
    void ensureLegacyRuntime();
  }
}

export function isMiniappBridgeConfigured(): boolean {
  if (!isMiniProgramEnv()) return false;
  if (hostOnDemandCapable) return true;
  return Boolean(sessionConfig !== null && !runtimeInstance?.isTerminated());
}

export function isMiniappBridgeReady(): boolean {
  return Boolean(isMiniappBridgeConfigured() && runtimeInstance?.isReady());
}

export function syncAppearanceToMiniapp(payload: MiniappAppearancePayload): void {
  pendingAppearance = { ...payload };
  if (!isMiniappBridgeConfigured() || appearanceFlushScheduled) return;
  appearanceFlushScheduled = true;
  queueMicrotask(() => {
    appearanceFlushScheduled = false;
    const latest = pendingAppearance;
    if (!latest || !isMiniappBridgeConfigured()) return;

    const coreTuple = appearanceCoreTuple(
      latest.language,
      latest.themeMode,
      latest.effectiveDark
    );
    const fullSig = appearanceSyncSig(latest);

    if (!lastSyncedAppearanceSig && lastHostAppearanceTuple && lastHostAppearanceTuple === coreTuple) {
      lastSyncedAppearanceSig = fullSig;
      return;
    }
    if (fullSig === lastSyncedAppearanceSig) return;

    if (runtimeInstance && !runtimeInstance.isTerminated()) {
      lastSyncedAppearanceSig = fullSig;
      lastHostAppearanceTuple = coreTuple;
      runtimeInstance.setAppearance(latest);
      return;
    }

    if (hostOnDemandCapable) {
      lastSyncedAppearanceSig = fullSig;
      lastHostAppearanceTuple = coreTuple;
      postMiniProgramMessage({ type: 'appearance_sync', ...latest });
      void invokeMiniProgramNavigateTo(
        `/pages/bridge/bridge?mode=ap&${buildAppearanceQuery(latest)}`
      );
      return;
    }

    if (sessionConfig) {
      lastSyncedAppearanceSig = fullSig;
      void ensureLegacyRuntime().then((rt) => rt?.setAppearance(latest));
    }
  });
}

export async function saveFileToMiniapp(
  blob: Blob,
  filename: string,
  kind: 'document' | 'image'
): Promise<SaveFileResult> {
  const rt = await provisionOnDemandRuntime();
  if (!rt) return { ok: false, reason: 'NOT_CONFIGURED' };
  return rt.saveFile(blob, filename, kind);
}

export async function pickImageFromMiniapp(maxBytes?: number): Promise<PickImageResult> {
  const rt = await provisionOnDemandRuntime();
  if (!rt) return { status: 'error', message: 'NOT_CONFIGURED' };
  return rt.pickImage(maxBytes);
}

export async function scanQrFromMiniapp(): Promise<ScanQrResult> {
  const rt = await provisionOnDemandRuntime();
  if (!rt) return { status: 'error', message: 'NOT_CONFIGURED' };
  return rt.scanQr();
}

export function __setBridgeIdleTimeoutForTest(ms: number | undefined): void {
  idleTimeoutOverrideMs = ms;
}

export function __resetMiniappBridgeForTest(): void {
  runtimeInstance?.destroy();
  runtimeInstance = null;
  runtimePromise = null;
  provisionPromise = null;
  jweixinLoadPromise = null;
  sessionConfig = null;
  hostOnDemandCapable = false;
  pendingAppearance = null;
  appearanceFlushScheduled = false;
  lastHostAppearanceTuple = '';
  lastSyncedAppearanceSig = '';
  pagehideBound = false;
  idleTimeoutOverrideMs = undefined;
  initialized = false;
}
