/**
 * Optical refraction engine deeply customized from mkj0kjay/vue-web-liquid-glass (MIT).
 * Generates Snell's-law RGBA displacement maps, specular rim highlight maps,
 * asymptotic rubber-band drag clamping, and SVG backdrop-filter capability checks.
 */

type BezelSurfaceType = 'convex_circle' | 'convex_squircle' | 'concave' | 'lip';

export interface OpticalFilterConfig {
  width: number;
  height: number;
  radius: number;
  bezelWidth: number;
  glassThickness: number;
  refractiveIndex: number;
  bezelType: BezelSurfaceType;
  blur?: number;
  specularOpacity?: number;
  specularSaturation?: number;
  quality?: number;
}

interface OpticalMapResult {
  dispUrl: string;
  specUrl: string;
  maxDisplacement: number;
}

const MAX_CACHE_ENTRIES = 32;
const opticalCache = new Map<string, OpticalMapResult>();

export function lerp(start: number, end: number, t: number): number {
  return start * (1 - t) + end * t;
}

/**
 * Asymptotic bounded rubber-band damper: never exceeds `maxOvershoot`.
 */
export function rubberBand(overflow: number, maxOvershoot: number, resistance: number): number {
  if (overflow <= 0 || maxOvershoot <= 0) return 0;
  return (maxOvershoot * overflow) / (overflow + Math.max(1e-6, resistance));
}

export function clampBezelWidth(bezelWidth: number, radius: number): number {
  const maxSafe = Math.max(0.5, radius - 0.5);
  return Math.max(0.5, Math.min(bezelWidth, maxSafe));
}

export function getSurfaceHeightFn(bezelType: BezelSurfaceType): (x: number) => number {
  const convexCircle = (x: number) => Math.sqrt(Math.max(0, 1 - (1 - x) ** 2));
  const convexSquircle = (x: number) => Math.pow(Math.max(0, 1 - Math.pow(1 - x, 4)), 0.25);
  const concave = (x: number) => 1 - convexCircle(x);
  const lip = (x: number) => {
    const convex = convexSquircle(Math.min(1, x * 2));
    const cav = concave(x) + 0.1;
    const smootherstep = 6 * x ** 5 - 15 * x ** 4 + 10 * x ** 3;
    return convex * (1 - smootherstep) + cav * smootherstep;
  };

  switch (bezelType) {
    case 'convex_circle':
      return convexCircle;
    case 'concave':
      return concave;
    case 'lip':
      return lip;
    case 'convex_squircle':
    default:
      return convexSquircle;
  }
}

export function calculateDisplacementProfile(
  glassThickness = 200,
  bezelWidth = 50,
  bezelHeightFn: (x: number) => number = getSurfaceHeightFn('convex_squircle'),
  refractiveIndex = 1.5,
  samples = 128
): number[] {
  const eta = 1 / refractiveIndex;

  function refract(normalX: number, normalY: number): [number, number] | null {
    const dot = normalY;
    const k = 1 - eta * eta * (1 - dot * dot);
    if (k < 0) return null;
    const kSqrt = Math.sqrt(k);
    return [-(eta * dot + kSqrt) * normalX, eta - (eta * dot + kSqrt) * normalY];
  }

  return Array.from({ length: samples }, (_, i) => {
    const x = i / samples;
    const y = bezelHeightFn(x);
    const dx = x < 1 ? 0.0001 : -0.0001;
    const y2 = bezelHeightFn(Math.min(1, Math.max(0, x + dx)));
    const derivative = (y2 - y) / dx;
    const magnitude = Math.sqrt(derivative * derivative + 1) || 1;
    const normalX = -derivative / magnitude;
    const normalY = -1 / magnitude;
    const refracted = refract(normalX, normalY);
    if (!refracted || Math.abs(refracted[1]) < 1e-6) return 0;
    const remainingHeight = y * bezelWidth + glassThickness;
    const result = refracted[0] * (remainingHeight / refracted[1]);
    return Number.isFinite(result) ? result : 0;
  });
}

function createBuffer(width: number, height: number, fillHex: number): {
  width: number;
  height: number;
  data: Uint8ClampedArray;
} {
  const bufferWidth = Math.max(1, Math.floor(width));
  const bufferHeight = Math.max(1, Math.floor(height));
  const data = new Uint8ClampedArray(bufferWidth * bufferHeight * 4);
  new Uint32Array(data.buffer).fill(fillHex);
  return { width: bufferWidth, height: bufferHeight, data };
}

function buildDisplacementBuffer(
  width: number,
  height: number,
  bezelWidth: number,
  maximumDisplacement: number,
  precomputedMap: number[],
  dpr = 2
): { width: number; height: number; data: Uint8ClampedArray } {
  const buf = createBuffer(width * dpr, height * dpr, 0xff008080);
  const objectW = buf.width;
  const objectH = buf.height;
  const bezel = bezelWidth * dpr;
  const radius = Math.min(objectW, objectH) / 2;

  for (let y1 = 0; y1 < buf.height; y1++) {
    for (let x1 = 0; x1 < buf.width; x1++) {
      const idx = (y1 * buf.width + x1) * 4;
      const isLeft = x1 < radius;
      const isRight = x1 >= objectW - radius;
      const isTop = y1 < radius;
      const isBottom = y1 >= objectH - radius;

      let distToEdge = 0;
      let normalX = 0;
      let normalY = 0;
      let inBezel = false;

      if ((isLeft || isRight) && (isTop || isBottom)) {
        const x = isLeft ? x1 - radius : x1 - (objectW - radius);
        const y = isTop ? y1 - radius : y1 - (objectH - radius);
        const distCenter = Math.sqrt(x * x + y * y);
        distToEdge = radius - distCenter;
        if (distToEdge >= -1 && distToEdge <= bezel) {
          inBezel = true;
          const mag = distCenter || 1;
          normalX = x / mag;
          normalY = y / mag;
        }
      } else if (isLeft || isRight) {
        distToEdge = isLeft ? x1 : objectW - 1 - x1;
        if (distToEdge <= bezel) {
          inBezel = true;
          normalX = isLeft ? -1 : 1;
          normalY = 0;
        }
      } else if (isTop || isBottom) {
        distToEdge = isTop ? y1 : objectH - 1 - y1;
        if (distToEdge <= bezel) {
          inBezel = true;
          normalX = 0;
          normalY = isTop ? -1 : 1;
        }
      }

      if (inBezel && distToEdge >= 0) {
        const bezelIndex = Math.min(
          precomputedMap.length - 1,
          Math.max(0, Math.floor((distToEdge / bezel) * precomputedMap.length))
        );
        const distance = precomputedMap[bezelIndex] ?? 0;
        const dX = (-normalX * distance) / maximumDisplacement;
        const dY = (-normalY * distance) / maximumDisplacement;
        buf.data[idx] = Math.min(255, Math.max(0, Math.round(128 + dX * 127)));
        buf.data[idx + 1] = Math.min(255, Math.max(0, Math.round(128 + dY * 127)));
        buf.data[idx + 2] = 0;
        buf.data[idx + 3] = 255;
      }
    }
  }

  return buf;
}

function buildSpecularBuffer(
  width: number,
  height: number,
  radius: number,
  bezelWidth: number,
  specularAngle = Math.PI / 3,
  dpr = 2
): { width: number; height: number; data: Uint8ClampedArray } {
  const safeBezel = clampBezelWidth(bezelWidth, radius);
  const buf = createBuffer(width * dpr, height * dpr, 0x00000000);
  const r = radius * dpr;
  const b = safeBezel * dpr;
  const specVecX = Math.cos(specularAngle);
  const specVecY = Math.sin(specularAngle);
  const rSq = r * r;
  const rPlusOneSq = (r + dpr) * (r + dpr);
  const rMinusBezelSq = Math.max(0, (r - b) * (r - b));
  const wBetweenR = Math.max(0, buf.width - r * 2);
  const hBetweenR = Math.max(0, buf.height - r * 2);

  for (let y1 = 0; y1 < buf.height; y1++) {
    for (let x1 = 0; x1 < buf.width; x1++) {
      const idx = (y1 * buf.width + x1) * 4;
      const isLeft = x1 < r;
      const isRight = x1 >= buf.width - r;
      const isTop = y1 < r;
      const isBottom = y1 >= buf.height - r;

      const x = isLeft ? x1 - r : isRight ? x1 - r - wBetweenR : 0;
      const y = isTop ? y1 - r : isBottom ? y1 - r - hBetweenR : 0;
      const distSq = x * x + y * y;

      if (distSq <= rPlusOneSq && distSq >= rMinusBezelSq) {
        const distCenter = Math.sqrt(distSq) || 1;
        const distSide = r - distCenter;
        const opacity =
          distSq < rSq
            ? 1
            : 1 - (distCenter - Math.sqrt(rSq)) / (Math.sqrt(rPlusOneSq) - Math.sqrt(rSq));
        const cos = x / distCenter;
        const sin = -y / distCenter;
        const dot = Math.abs(cos * specVecX + sin * specVecY);
        const radialTerm = 1 - (1 - distSide / dpr) ** 2;
        const coef = radialTerm > 0 ? dot * Math.sqrt(radialTerm) : 0;
        const color = 255 * coef;
        const alpha = color * coef * opacity;
        buf.data[idx] = color;
        buf.data[idx + 1] = color;
        buf.data[idx + 2] = color;
        buf.data[idx + 3] = alpha;
      }
    }
  }

  return buf;
}

function bufferToDataUrl(buf: { width: number; height: number; data: Uint8ClampedArray }): string {
  if (typeof document === 'undefined' || typeof ImageData === 'undefined') return '';
  try {
    const canvas = document.createElement('canvas');
    canvas.width = buf.width;
    canvas.height = buf.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    const img = new ImageData(new Uint8ClampedArray(buf.data), buf.width, buf.height);
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return '';
  }
}

export function generateOpticalMaps(cfg: OpticalFilterConfig): OpticalMapResult {
  const quality = cfg.quality ?? 2;
  const safeBezel = clampBezelWidth(cfg.bezelWidth, cfg.radius);
  const specAngle = Math.PI / 3;
  const cacheKey = [
    cfg.width,
    cfg.height,
    cfg.radius,
    safeBezel,
    cfg.glassThickness,
    cfg.refractiveIndex,
    cfg.bezelType,
    quality,
  ].join(':');

  const cached = opticalCache.get(cacheKey);
  if (cached) return cached;

  const surfaceFn = getSurfaceHeightFn(cfg.bezelType);
  const precomputedMap = calculateDisplacementProfile(
    cfg.glassThickness,
    safeBezel,
    surfaceFn,
    cfg.refractiveIndex
  );
  const maxDisplacement = Math.max(...precomputedMap.map((v) => Math.abs(v))) || 1;

  const dispBuf = buildDisplacementBuffer(
    cfg.width,
    cfg.height,
    safeBezel,
    100,
    precomputedMap,
    quality
  );
  const specBuf = buildSpecularBuffer(
    cfg.width,
    cfg.height,
    cfg.radius,
    safeBezel,
    specAngle,
    quality
  );

  const result: OpticalMapResult = {
    dispUrl: bufferToDataUrl(dispBuf),
    specUrl: bufferToDataUrl(specBuf),
    maxDisplacement,
  };

  if (opticalCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = opticalCache.keys().next().value;
    if (oldestKey !== undefined) opticalCache.delete(oldestKey);
  }
  opticalCache.set(cacheKey, result);
  return result;
}

export function supportsSvgBackdropFilter(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches) return false;
  const hasChrome = Boolean((window as Window & { chrome?: unknown }).chrome);
  const ua = navigator.userAgent || '';
  return hasChrome || (/Chrome|Chromium|Edg\//.test(ua) && !/Firefox/.test(ua));
}
