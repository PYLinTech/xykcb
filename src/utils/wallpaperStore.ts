import {
  listStoredAccountIds,
  listStoredWallpaperIds,
  measureUtf8Bytes,
  normalizeAccountScope,
  readAccountSection,
  removeAccountSection,
  writeAccountSection,
} from '@/platform/localDataStore';

const MAX_WALLPAPER_DIM = 1920;
const FALLBACK_WALLPAPER_DIM = 1280;
const SOFT_DATA_URL_LIMIT = 1_200_000;
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const WALLPAPER_QUALITY = 0.86;
const FALLBACK_WALLPAPER_QUALITY = 0.78;

export type WallpaperErrorCode = 'INVALID_TYPE' | 'FILE_TOO_LARGE' | 'SAVE_FAILED';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
        resolve(reader.result);
      } else {
        reject(new Error('READ_FAILED'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('READ_FAILED'));
    reader.readAsDataURL(file);
  });
}

function encodeImageBounded(
  img: HTMLImageElement,
  srcW: number,
  srcH: number,
  maxDim: number,
  quality: number
): string | null {
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, targetW, targetH);
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp')) {
    return webp;
  }
  const jpeg = canvas.toDataURL('image/jpeg', quality);
  return jpeg.startsWith('data:image/jpeg') ? jpeg : null;
}

function resizeDataUrlWithCanvas(dataUrl: string): Promise<string> {
  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(dataUrl);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        if (!srcW || !srcH) {
          resolve(dataUrl);
          return;
        }
        const primary = encodeImageBounded(img, srcW, srcH, MAX_WALLPAPER_DIM, WALLPAPER_QUALITY);
        if (!primary) {
          resolve(dataUrl);
          return;
        }
        if (primary.length <= SOFT_DATA_URL_LIMIT) {
          resolve(primary);
          return;
        }
        const secondary = encodeImageBounded(
          img,
          srcW,
          srcH,
          FALLBACK_WALLPAPER_DIM,
          FALLBACK_WALLPAPER_QUALITY
        );
        resolve(secondary && secondary.length < primary.length ? secondary : primary);
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/** Validate, read, and resize an uploaded image file to a bounded local Data URL. */
export async function compressWallpaperFile(file: File): Promise<string> {
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('INVALID_TYPE');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') {
    return rawDataUrl;
  }
  return resizeDataUrlWithCanvas(rawDataUrl);
}

/** Persist custom wallpaper Data URL directly inside the target account's local chunk. */
export async function saveWallpaperDataUrl(dataUrl: string, scope?: string): Promise<boolean> {
  return writeAccountSection(scope, 'wallpaper', dataUrl);
}

/** Synchronously load stored custom wallpaper Data URL for initial paint without flicker. */
export function loadWallpaperDataUrlSync(scope?: string): string {
  return readAccountSection<string>(scope, 'wallpaper', '');
}

/** Return total UTF-8 byte length of cached wallpapers belonging to all other accounts. */
export async function getOtherAccountsWallpaperBytes(activeScope?: string): Promise<number> {
  const normalizedActive = normalizeAccountScope(activeScope);
  const candidateIds = new Set<string>([...listStoredAccountIds(), ...listStoredWallpaperIds()]);
  let total = 0;
  for (const id of candidateIds) {
    if (id === normalizedActive) continue;
    const dataUrl = readAccountSection<string>(id, 'wallpaper', '');
    if (dataUrl) {
      total += measureUtf8Bytes(dataUrl);
    }
  }
  return total;
}

/** Clear custom wallpaper from the target account's local chunk. */
export async function clearWallpaperDataUrl(scope?: string): Promise<void> {
  removeAccountSection(scope, 'wallpaper');
}
