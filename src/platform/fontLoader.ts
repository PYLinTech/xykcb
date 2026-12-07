export type FontKey =
  | 'system'
  | 'DingTalk-JinBuTi'
  | 'ChildFunSans'
  | 'PingFangSanSheng'
  | 'LXGWWenKaiScreen'
  | 'MiSansVF';

interface FontDefinition {
  key: FontKey;
  fileName: string | null;
}

export const FONT_OPTIONS: FontDefinition[] = [
  { key: 'system', fileName: null },
  { key: 'DingTalk-JinBuTi', fileName: 'DingTalk-JinBuTi.woff2' },
  { key: 'ChildFunSans', fileName: 'ChildFunSans.woff2' },
  { key: 'PingFangSanSheng', fileName: 'PingFangSanShengTi.woff2' },
  { key: 'LXGWWenKaiScreen', fileName: 'LXGWWenKaiScreen.woff2' },
  { key: 'MiSansVF', fileName: 'MiSansVF.woff2' },
];

export const DEFAULT_FONT_KEY: FontKey = 'DingTalk-JinBuTi';

const FONT_MAP = new Map<FontKey, FontDefinition>(
  FONT_OPTIONS.map((item) => [item.key, item])
);

const SYSTEM_FALLBACK_STACK =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Inter", system-ui, -apple-system, sans-serif';

const DB_NAME = 'xykcb_fonts';
const DB_VERSION = 1;
const STORE_NAME = 'fonts';

let dbPromise: Promise<IDBDatabase | null> | null = null;
const loadedFonts = new Set<FontKey>();
const inFlightLoads = new Map<FontKey, Promise<boolean>>();
let latestFontReqSeq = 0;
let cacheEpoch = 0;
let cachedFontReadyPromise: Promise<void> | null = null;

export function normalizeFontKey(value?: string | null): FontKey {
  if (value && FONT_MAP.has(value as FontKey)) {
    return value as FontKey;
  }
  return DEFAULT_FONT_KEY;
}

function openFontDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          dbPromise = null;
        };
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'name' });
        }
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

async function readFontFromCache(fileName: string): Promise<ArrayBuffer | null> {
  const db = await openFontDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(fileName);
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        const data = req.result?.data;
        resolve(data instanceof ArrayBuffer ? data : null);
      };
    } catch {
      resolve(null);
    }
  });
}

async function writeFontToCache(fileName: string, data: ArrayBuffer): Promise<void> {
  const db = await openFontDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ name: fileName, data });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function hasFontInDocument(fontKey: FontKey): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  let matched = false;
  document.fonts.forEach((face) => {
    const family = face.family.replace(/^["']|["']$/g, '');
    if (family === fontKey && face.status === 'loaded') {
      matched = true;
    }
  });
  return matched;
}

function applyCssFontStack(fontKey: FontKey): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (fontKey === 'system') {
    root.style.setProperty('--font-sans', SYSTEM_FALLBACK_STACK);
  } else {
    root.style.setProperty('--font-sans', `"${fontKey}", ${SYSTEM_FALLBACK_STACK}`);
  }
}

export interface FontLoadOptions {
  deferNetworkMs?: number;
}

function waitForNetworkSlot(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(() => resolve(), { timeout: ms });
    } else if (typeof setTimeout === 'function') {
      setTimeout(resolve, ms);
    } else {
      resolve();
    }
  });
}

async function ensureFontLoaded(
  fontKey: FontKey,
  opts?: FontLoadOptions,
  onCacheMiss?: () => void
): Promise<boolean> {
  const existing = inFlightLoads.get(fontKey);
  if (existing) return existing;

  const def = FONT_MAP.get(fontKey);
  if (!def?.fileName || typeof FontFace === 'undefined' || typeof fetch === 'undefined') {
    onCacheMiss?.();
    return false;
  }

  const startEpoch = cacheEpoch;
  let task!: Promise<boolean>;
  task = (async (): Promise<boolean> => {
    try {
      let buffer = await readFontFromCache(def.fileName!);
      let fetchedFromNetwork = false;
      if (!buffer) {
        onCacheMiss?.();
        if (opts?.deferNetworkMs && opts.deferNetworkMs > 0) {
          await waitForNetworkSlot(opts.deferNetworkMs);
          if (startEpoch !== cacheEpoch) {
            return false;
          }
        }
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 30000);
        try {
          const response = await fetch(`/fonts/${def.fileName}`, { signal: controller.signal });
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }
          buffer = await response.arrayBuffer();
          fetchedFromNetwork = true;
          if (startEpoch !== cacheEpoch) {
            return false;
          }
        } finally {
          window.clearTimeout(timer);
        }
      }

      if (startEpoch !== cacheEpoch) {
        return false;
      }
      if (!loadedFonts.has(fontKey) || !hasFontInDocument(fontKey)) {
        const fontFace = new FontFace(fontKey, buffer, { display: 'swap' });
        const loaded = await fontFace.load();
        if (startEpoch !== cacheEpoch) {
          return false;
        }
        document.fonts.add(loaded);
        loadedFonts.add(fontKey);
      }
      if (fetchedFromNetwork) {
        await writeFontToCache(def.fileName!, buffer);
      }
      return true;
    } catch {
      return false;
    } finally {
      if (inFlightLoads.get(fontKey) === task) {
        inFlightLoads.delete(fontKey);
      }
    }
  })();

  inFlightLoads.set(fontKey, task);
  return task;
}

export function waitForCachedFontReady(timeoutMs = 100): Promise<void> {
  const ready = cachedFontReadyPromise;
  if (!ready || typeof window === 'undefined') {
    return ready ?? Promise.resolve();
  }
  return Promise.race([
    ready,
    new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
  ]);
}

export async function loadAndApplyFont(
  rawKey: string,
  opts?: FontLoadOptions
): Promise<boolean> {
  const fontKey = normalizeFontKey(rawKey);
  const reqSeq = ++latestFontReqSeq;
  if (fontKey === 'system') {
    applyCssFontStack('system');
    cachedFontReadyPromise = Promise.resolve();
    return true;
  }

  let resolveCachedReady!: () => void;
  cachedFontReadyPromise = new Promise<void>((resolve) => {
    resolveCachedReady = resolve;
  });

  try {
    const ok = await ensureFontLoaded(fontKey, opts, resolveCachedReady);
    if (reqSeq !== latestFontReqSeq) {
      return ok;
    }
    applyCssFontStack(ok ? fontKey : 'system');
    return ok;
  } finally {
    resolveCachedReady();
  }
}

/** Return total byte size of cached custom font binaries in IndexedDB. */
export async function getFontCacheBytes(): Promise<number> {
  const db = await openFontDB();
  if (!db) return 0;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onerror = () => resolve(0);
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        let total = 0;
        for (const entry of rows) {
          total += entry?.data?.byteLength ?? 0;
        }
        resolve(total);
      };
    } catch {
      resolve(0);
    }
  });
}

/** Clear all cached font binaries from IndexedDB and unregister loaded FontFaces. */
export async function clearFontCache(): Promise<void> {
  cacheEpoch += 1;
  cachedFontReadyPromise = null;
  inFlightLoads.clear();
  if (typeof document !== 'undefined' && typeof document.fonts?.delete === 'function') {
    const customKeys = new Set<string>(
      FONT_OPTIONS.filter((opt) => opt.key !== 'system').map((opt) => opt.key),
    );
    const matchingFaces: FontFace[] = [];
    document.fonts.forEach((face) => {
      if (customKeys.has(face.family.replace(/^["']|["']$/g, ''))) {
        matchingFaces.push(face);
      }
    });
    for (const face of matchingFaces) {
      document.fonts.delete(face);
    }
  }
  loadedFonts.clear();
  const db = await openFontDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
