import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearFontCache,
  getFontCacheBytes,
  loadAndApplyFont,
} from '@/platform/fontLoader';
import {
  GUEST_SCOPE,
  readAccountSection,
  writeAccountSection,
} from '@/platform/localDataStore';
import {
  useSettingsStore,
} from '@/stores/settings';

function ensureLocalStorageMock(): void {
  if (typeof window.localStorage?.getItem === 'function') return;
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(window, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
}

function createInMemoryIndexedDB() {
  const stores = new Map<string, Map<string, unknown>>();

  function getStore(name: string): Map<string, unknown> {
    let map = stores.get(name);
    if (!map) {
      map = new Map<string, unknown>();
      stores.set(name, map);
    }
    return map;
  }

  return {
    open(_dbName: string) {
      const req: Record<string, unknown> = {};
      const storeNames = {
        contains: (name: string) => stores.has(name),
      };
      const db = {
        objectStoreNames: storeNames,
        onclose: null as null | (() => void),
        createObjectStore(name: string) {
          getStore(name);
        },
        transaction(storeName: string) {
          const tx: Record<string, unknown> = {
            oncomplete: null,
            onerror: null,
            onabort: null,
          };
          const map = getStore(storeName);
          const scheduleComplete = () => {
            queueMicrotask(() => {
              if (typeof tx.oncomplete === 'function') {
                (tx.oncomplete as () => void)();
              }
            });
          };
          return Object.assign(tx, {
            objectStore() {
              return {
                get(key: string) {
                  const getReq: Record<string, unknown> = {
                    result: map.get(key),
                    onerror: null,
                    onsuccess: null,
                  };
                  queueMicrotask(() => {
                    if (typeof getReq.onsuccess === 'function') {
                      (getReq.onsuccess as () => void)();
                    }
                  });
                  return getReq;
                },
                getAll() {
                  const allReq: Record<string, unknown> = {
                    result: Array.from(map.values()),
                    onerror: null,
                    onsuccess: null,
                  };
                  queueMicrotask(() => {
                    if (typeof allReq.onsuccess === 'function') {
                      (allReq.onsuccess as () => void)();
                    }
                  });
                  return allReq;
                },
                put(record: { name: string }) {
                  map.set(record.name, record);
                  const putReq: Record<string, unknown> = {
                    onerror: null,
                    onsuccess: null,
                  };
                  queueMicrotask(() => {
                    if (typeof putReq.onsuccess === 'function') {
                      (putReq.onsuccess as () => void)();
                    }
                    scheduleComplete();
                  });
                  return putReq;
                },
                clear() {
                  map.clear();
                  const clearReq: Record<string, unknown> = {
                    onerror: null,
                    onsuccess: null,
                  };
                  queueMicrotask(() => {
                    if (typeof clearReq.onsuccess === 'function') {
                      (clearReq.onsuccess as () => void)();
                    }
                    scheduleComplete();
                  });
                  return clearReq;
                },
              };
            },
          });
        },
      };
      queueMicrotask(() => {
        req.result = db;
        if (typeof req.onupgradeneeded === 'function') {
          (req.onupgradeneeded as () => void)();
        }
        if (typeof req.onsuccess === 'function') {
          (req.onsuccess as () => void)();
        }
      });
      return req;
    },
  };
}

describe('cacheStorage, settings reset & font cache consistency', () => {
  const originalIndexedDB = globalThis.indexedDB;
  const originalFontFace = globalThis.FontFace;
  const originalFetch = globalThis.fetch;
  const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');

  beforeAll(() => {
    ensureLocalStorageMock();
  });

  beforeEach(() => {
    ensureLocalStorageMock();
    window.localStorage.clear();
    setActivePinia(createPinia());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDB,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'FontFace', {
      value: originalFontFace,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'fetch', {
      value: originalFetch,
      configurable: true,
      writable: true,
    });
    if (originalFonts) {
      Object.defineProperty(document, 'fonts', originalFonts);
    }
  });

  it('resetAll removes scoped settings JSON while preserving embedded wallpaper', async () => {
    const store = useSettingsStore();
    store.setTheme('dark');
    store.setAutoUpdate(true);
    expect(readAccountSection(GUEST_SCOPE, 'settings', null)).not.toBeNull();
    writeAccountSection(GUEST_SCOPE, 'wallpaper', 'data:image/png;base64,AAA');

    await store.resetAll();

    expect(readAccountSection(GUEST_SCOPE, 'settings', null)).toBeNull();
    expect(readAccountSection(GUEST_SCOPE, 'wallpaper', '')).toBe(
      'data:image/png;base64,AAA',
    );
  });

  it('re-fetches and caches font bytes after clearFontCache instead of skipping via in-memory set', async () => {
    const registeredFaces = new Set<{ family: string; status: string }>();
    const fontSetMock = {
      add(face: { family: string; status: string }) {
        registeredFaces.add(face);
      },
      delete(face: { family: string; status: string }) {
        registeredFaces.delete(face);
      },
      forEach(cb: (face: { family: string; status: string }) => void) {
        registeredFaces.forEach(cb);
      },
    };
    Object.defineProperty(document, 'fonts', {
      value: fontSetMock,
      configurable: true,
    });

    class MockFontFace {
      family: string;
      status = 'unloaded';
      constructor(family: string, _source: ArrayBuffer) {
        this.family = family;
      }
      async load() {
        this.status = 'loaded';
        return this;
      }
    }

    const fakeFontBytes = new Uint8Array(128).buffer;
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => fakeFontBytes.slice(0),
    }));

    Object.defineProperty(globalThis, 'indexedDB', {
      value: createInMemoryIndexedDB(),
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'FontFace', {
      value: MockFontFace,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'fetch', {
      value: fetchMock,
      configurable: true,
      writable: true,
    });

    expect(await loadAndApplyFont('DingTalk-JinBuTi')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await getFontCacheBytes()).toBe(128);
    expect(registeredFaces.size).toBe(1);

    await clearFontCache();
    expect(await getFontCacheBytes()).toBe(0);
    expect(registeredFaces.size).toBe(0);

    // Simulate subsequent settingsStore.resetAll() applying DEFAULT_FONT_KEY
    expect(await loadAndApplyFont('DingTalk-JinBuTi')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await getFontCacheBytes()).toBe(128);
    expect(registeredFaces.size).toBe(1);
  });
});
