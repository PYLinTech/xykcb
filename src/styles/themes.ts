export type ThemeMode = 'system' | 'light' | 'dark';

export type BrandColorKey =
  | 'freedomOrange'
  | 'vividYellow'
  | 'appleGreen'
  | 'distantCyan'
  | 'iceBlue'
  | 'dreamyPurple'
  | 'sheerPink';

interface BrandColorOption {
  key: BrandColorKey;
  hex: string;
}

export const BRAND_COLOR_OPTIONS: BrandColorOption[] = [
  { key: 'freedomOrange', hex: '#f97316' },
  { key: 'vividYellow', hex: '#ffc107' },
  { key: 'appleGreen', hex: '#34c759' },
  { key: 'distantCyan', hex: '#06b6d4' },
  { key: 'iceBlue', hex: '#3b82f6' },
  { key: 'dreamyPurple', hex: '#9b6dff' },
  { key: 'sheerPink', hex: '#ec4899' },
];

type PastelQuad = readonly [string, string, string, string];

const PASTEL_GRADIENT_PALETTES: Record<BrandColorKey, { light: PastelQuad; dark: PastelQuad }> = {
  freedomOrange: {
    light: ['#FFE0C2', '#FFF2DF', '#FFD4B8', '#FCE9C8'],
    dark: ['#3B1D0E', '#17100C', '#4A2512', '#26140D'],
  },
  vividYellow: {
    light: ['#FFF0B8', '#FFF8DC', '#FDE5A8', '#F4F3C8'],
    dark: ['#36290B', '#15130B', '#45340E', '#241E0C'],
  },
  appleGreen: {
    light: ['#C9F2D4', '#E8FAEC', '#BDEBD6', '#E4F6C8'],
    dark: ['#0D331B', '#09140E', '#124227', '#0E261C'],
  },
  distantCyan: {
    light: ['#BFEFF7', '#E3F8FC', '#C7F0EA', '#D8ECFA'],
    dark: ['#092E38', '#081216', '#0D3D4A', '#0D2330'],
  },
  iceBlue: {
    light: ['#C7E0FF', '#E6F1FF', '#D2DDFC', '#CBEBF8'],
    dark: ['#102446', '#090F1A', '#16315C', '#14203B'],
  },
  dreamyPurple: {
    light: ['#E1D1FF', '#F2ECFF', '#EAD4FA', '#D8DDFD'],
    dark: ['#261745', '#0E0B17', '#331F5C', '#1F1536'],
  },
  sheerPink: {
    light: ['#FFD1E6', '#FFF0F7', '#FBD6F0', '#FFE0D9'],
    dark: ['#3D1229', '#160A11', '#4F1836', '#2B1124'],
  },
};

export function getPastelGradientPalette(key: BrandColorKey, mode: 'light' | 'dark'): PastelQuad {
  const entry = PASTEL_GRADIENT_PALETTES[key] ?? PASTEL_GRADIENT_PALETTES[DEFAULT_BRAND_COLOR];
  return mode === 'dark' ? entry.dark : entry.light;
}

export const BRAND_COLOR_GRADIENT =
  'linear-gradient(90deg, #f97316 0%, #ffc107 16.67%, #34c759 33.33%, #06b6d4 50%, #3b82f6 66.67%, #9b6dff 83.33%, #ec4899 100%)';

export const DEFAULT_BRAND_COLOR: BrandColorKey = 'appleGreen';
export const DEFAULT_THEME_MODE: ThemeMode = 'system';

export function getBrandHex(key: string): string {
  return BRAND_COLOR_OPTIONS.find((c) => c.key === key)?.hex ?? '#34c759';
}

export function normalizeBrandColor(value?: string | null): BrandColorKey {
  if (value && BRAND_COLOR_OPTIONS.some((c) => c.key === value)) {
    return value as BrandColorKey;
  }
  return DEFAULT_BRAND_COLOR;
}

export function normalizeThemeMode(value?: string | null): ThemeMode {
  const v = String(value || '').toLowerCase();
  if (v === 'light' || v === 'dark' || v === 'system') return v;
  return DEFAULT_THEME_MODE;
}
