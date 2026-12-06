import { createAppAdapter } from './appAdapter';
import { getRuntimeEnv } from './env';
import type {
  HostAdapter,
  HostAppearancePayload,
  HostCapabilities,
  PickFileOptions,
  PickFileResult,
  PickImageResult,
  RuntimeEnv,
  SaveFileOptions,
  SaveFileResult,
  ScanQrResult,
  XykcbAppInfo,
} from './types';
import { createWebAdapter } from './webAdapter';

export * from './types';
export {
  getRuntimeEnv,
  getRuntimeEnvI18nKey,
  isAppEnv,
  isEmbeddedHost,
  isMiniProgramEnv,
} from './env';

type MiniappModule = typeof import('./miniappAdapter');

const MINIAPP_CAPS: HostCapabilities = {
  openAppSettings: false,
  nativeSaveFile: true,
  nativePickImage: true,
  nativePickFile: true,
  nativeScanQr: true,
  shareTimeline: true,
  stayInShellOnRevoke: true,
};

let miniappModPromise: Promise<MiniappModule> | null = null;
let loadedMiniappMod: MiniappModule | null = null;
let loadedMiniappAdapter: HostAdapter | null = null;
let pendingApTuple = '';
let pendingIdleTimeoutMs: number | undefined;

function scrubMiniappApParam(): string {
  if (typeof window === 'undefined') return '';
  let parsed: URL;
  try {
    parsed = new URL(window.location.href);
  } catch {
    return '';
  }
  if (!parsed.searchParams.has('_ap')) return '';
  const raw = (parsed.searchParams.get('_ap') || '').trim();
  parsed.searchParams.delete('_ap');
  try {
    window.history.replaceState(
      window.history.state,
      '',
      `${parsed.pathname}${parsed.search}${parsed.hash}` || '/'
    );
  } catch {
    // ignore history restriction
  }
  const parts = raw.split('.');
  if (parts.length !== 3) return '';
  const [lang, tm, dk] = parts;
  if (!lang || !tm || (dk !== '0' && dk !== '1')) return '';
  return `${lang}|${tm}|${dk}`;
}

function loadMiniappAdapter(): Promise<HostAdapter> {
  if (loadedMiniappAdapter) return Promise.resolve(loadedMiniappAdapter);
  if (!miniappModPromise) {
    miniappModPromise = import('./miniappAdapter').then((mod) => {
      loadedMiniappMod = mod;
      if (pendingApTuple) {
        mod.setInitialApTuple(pendingApTuple);
      }
      if (pendingIdleTimeoutMs !== undefined) {
        mod.setMiniappIdleTimeoutForTest(pendingIdleTimeoutMs);
      }
      return mod;
    });
  }
  return miniappModPromise.then((mod) => {
    if (!loadedMiniappAdapter) {
      loadedMiniappAdapter = mod.createMiniappAdapter();
    }
    return loadedMiniappAdapter;
  });
}

function createLazyMiniappAdapter(): HostAdapter {
  return {
    env: 'miniprogram',
    capabilities: MINIAPP_CAPS,
    init() {
      const tuple = scrubMiniappApParam();
      pendingApTuple = tuple;
      loadedMiniappMod?.setInitialApTuple(tuple);
    },
    syncAppearance(payload: HostAppearancePayload) {
      void loadMiniappAdapter().then((adapter) => adapter.syncAppearance(payload));
    },
    saveFile(blob: Blob, filename: string, options: SaveFileOptions): Promise<SaveFileResult> {
      return loadMiniappAdapter().then((adapter) => adapter.saveFile(blob, filename, options));
    },
    pickImage(maxBytes?: number): Promise<PickImageResult> {
      return loadMiniappAdapter().then((adapter) => adapter.pickImage(maxBytes));
    },
    pickFile(options?: PickFileOptions): Promise<PickFileResult> {
      return loadMiniappAdapter().then((adapter) => adapter.pickFile(options));
    },
    scanQr(): Promise<ScanQrResult> {
      return loadMiniappAdapter().then((adapter) => adapter.scanQr());
    },
    openShareTimeline(): Promise<boolean> {
      return loadMiniappAdapter().then((adapter) => adapter.openShareTimeline());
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
      loadedMiniappAdapter?.resetForTest?.();
      loadedMiniappAdapter = null;
      loadedMiniappMod = null;
      miniappModPromise = null;
      pendingApTuple = '';
      pendingIdleTimeoutMs = undefined;
    },
  };
}

const adapterCache: Partial<Record<RuntimeEnv, HostAdapter>> = {};
let initializedEnv: RuntimeEnv | null = null;

function resolveAdapter(): HostAdapter {
  const env = getRuntimeEnv();
  const cached = adapterCache[env];
  if (cached) return cached;
  const created =
    env === 'app'
      ? createAppAdapter()
      : env === 'miniprogram'
        ? createLazyMiniappAdapter()
        : createWebAdapter();
  adapterCache[env] = created;
  return created;
}

export const hostBridge: HostAdapter = {
  get env(): RuntimeEnv {
    return resolveAdapter().env;
  },
  get capabilities(): HostCapabilities {
    return resolveAdapter().capabilities;
  },
  init(): void {
    const adapter = resolveAdapter();
    if (initializedEnv === adapter.env) return;
    initializedEnv = adapter.env;
    adapter.init();
  },
  syncAppearance(payload: HostAppearancePayload): void {
    resolveAdapter().syncAppearance(payload);
  },
  saveFile(blob: Blob, filename: string, options: SaveFileOptions): Promise<SaveFileResult> {
    return resolveAdapter().saveFile(blob, filename, options);
  },
  pickImage(maxBytes?: number): Promise<PickImageResult> {
    return resolveAdapter().pickImage(maxBytes);
  },
  pickFile(options?: PickFileOptions): Promise<PickFileResult> {
    return resolveAdapter().pickFile(options);
  },
  scanQr(): Promise<ScanQrResult> {
    return resolveAdapter().scanQr();
  },
  openShareTimeline(): Promise<boolean> {
    return resolveAdapter().openShareTimeline();
  },
  openAppSettings(): boolean {
    return resolveAdapter().openAppSettings();
  },
  checkAppUpdate(): boolean {
    return resolveAdapter().checkAppUpdate();
  },
  joinQQGroup(groupKey: string, groupNumber?: string): boolean {
    return resolveAdapter().joinQQGroup(groupKey, groupNumber);
  },
  getAppInfo(): XykcbAppInfo | null {
    return resolveAdapter().getAppInfo();
  },
  navigateAfterConsentRevoked(): void {
    resolveAdapter().navigateAfterConsentRevoked();
  },
};

export function initHostBridge(): void {
  hostBridge.init();
}

export function __setMiniappIdleTimeoutForTest(ms: number | undefined): void {
  pendingIdleTimeoutMs = ms;
  loadedMiniappMod?.setMiniappIdleTimeoutForTest(ms);
}

export function __isMiniappRuntimeReadyForTest(): boolean {
  return loadedMiniappMod?.isMiniappRuntimeReady() ?? false;
}

export function __resetHostBridgeForTest(): void {
  for (const key of Object.keys(adapterCache) as RuntimeEnv[]) {
    adapterCache[key]?.resetForTest?.();
    delete adapterCache[key];
  }
  initializedEnv = null;
  pendingApTuple = '';
  pendingIdleTimeoutMs = undefined;
}
