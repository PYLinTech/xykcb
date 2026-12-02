import { createPinia, setActivePinia } from 'pinia';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GUEST_SCOPE } from '@/platform/localDataStore';
import { useSettingsStore } from '@/stores/settings';
import {
  clearWallpaperDataUrl,
  compressWallpaperFile,
  loadWallpaperDataUrl,
  MAX_UPLOAD_BYTES,
  saveWallpaperDataUrl,
} from '@/utils/wallpaperStore';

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

describe('wallpaperStore & settings wallpaper controls', () => {
  beforeAll(() => {
    ensureLocalStorageMock();
  });

  beforeEach(async () => {
    ensureLocalStorageMock();
    window.localStorage.clear();
    await clearWallpaperDataUrl(GUEST_SCOPE);
    setActivePinia(createPinia());
  });

  it('persists, loads, and clears wallpaper data URL via fallback storage', async () => {
    const sample = 'data:image/png;base64,iVBORw0KGgo=';
    expect(await saveWallpaperDataUrl(sample, GUEST_SCOPE)).toBe(true);
    expect(await loadWallpaperDataUrl(GUEST_SCOPE)).toBe(sample);

    await clearWallpaperDataUrl(GUEST_SCOPE);
    expect(await loadWallpaperDataUrl(GUEST_SCOPE)).toBe('');
  });

  it('rejects non-image files and oversized files', async () => {
    const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await expect(compressWallpaperFile(textFile)).rejects.toThrow('INVALID_TYPE');

    const hugeFile = {
      name: 'huge.png',
      type: 'image/png',
      size: MAX_UPLOAD_BYTES + 1,
    } as File;
    await expect(compressWallpaperFile(hugeFile)).rejects.toThrow('FILE_TOO_LARGE');
  });

  it('clamps wallpaper opacity and blur and clears reactive wallpaper state', async () => {
    const store = useSettingsStore();

    store.setWallpaperOpacity(-5);
    expect(store.wallpaperOpacity).toBe(0);
    store.setWallpaperOpacity(150);
    expect(store.wallpaperOpacity).toBe(100);
    store.setWallpaperOpacity(72.6);
    expect(store.wallpaperOpacity).toBe(73);

    store.setWallpaperBlur(-5);
    expect(store.wallpaperBlur).toBe(0);
    store.setWallpaperBlur(140);
    expect(store.wallpaperBlur).toBe(100);
    store.setWallpaperBlur(48.4);
    expect(store.wallpaperBlur).toBe(48);

    const svgFile = new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], 'bg.svg', {
      type: 'image/svg+xml',
    });
    expect(store.wallpaperEnabled).toBe(false);
    expect(store.isWallpaperActive).toBe(false);

    const res = await store.setWallpaperFile(svgFile);
    expect(res).toEqual({ ok: true });
    expect(store.hasWallpaper).toBe(true);
    expect(store.wallpaperEnabled).toBe(true);
    expect(store.isWallpaperActive).toBe(true);

    store.setWallpaperEnabled(false);
    expect(store.isWallpaperActive).toBe(false);
    expect(store.hasWallpaper).toBe(true);

    store.setWallpaperEnabled(true);
    expect(store.isWallpaperActive).toBe(true);

    await store.clearWallpaper();
    expect(store.hasWallpaper).toBe(false);
    expect(store.isWallpaperActive).toBe(false);
    expect(store.wallpaperUrl).toBe('');
  });
});
