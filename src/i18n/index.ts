import { createI18n } from 'vue-i18n';
import { GUEST_SCOPE, readAccountSection, readCommonSection } from '@/platform/localDataStore';
import zhCn, { type LocaleMessages } from './locales/zh-cn';

export type AppLocale = 'zh-cn' | 'en' | 'fr' | 'ru' | 'es' | 'ar';

export const SUPPORTED_LOCALES: readonly AppLocale[] = [
  'zh-cn',
  'en',
  'fr',
  'ru',
  'es',
  'ar',
] as const;

export function normalizeLocale(value?: string | null): AppLocale {
  const lower = String(value || '')
    .trim()
    .replace('_', '-')
    .toLowerCase();
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  if (lower === 'fr' || lower.startsWith('fr-')) return 'fr';
  if (lower === 'ru' || lower.startsWith('ru-')) return 'ru';
  if (lower === 'es' || lower.startsWith('es-')) return 'es';
  if (lower === 'ar' || lower.startsWith('ar-')) return 'ar';
  return 'zh-cn';
}

const BCP47_MAP: Record<AppLocale, string> = {
  'zh-cn': 'zh-CN',
  en: 'en',
  fr: 'fr',
  ru: 'ru',
  es: 'es',
  ar: 'ar',
};

export function toBcp47Locale(locale?: string | null): string {
  return BCP47_MAP[normalizeLocale(locale)];
}

export function isRtlLocale(locale?: string | null): boolean {
  return normalizeLocale(locale) === 'ar';
}

export function getLocaleDir(locale?: string | null): 'rtl' | 'ltr' {
  return isRtlLocale(locale) ? 'rtl' : 'ltr';
}

function readInitialLocale(): AppLocale {
  try {
    const auth = readCommonSection<{ activeAccountId?: unknown } | null>('auth', null);
    const scope =
      typeof auth?.activeAccountId === 'string' && auth.activeAccountId.trim()
        ? auth.activeAccountId.trim()
        : GUEST_SCOPE;
    const settings = readAccountSection<{ language?: unknown } | null>(scope, 'settings', null);
    if (typeof settings?.language === 'string') {
      return normalizeLocale(settings.language);
    }
  } catch {
    // Fallback to default locale
  }
  return 'zh-cn';
}

const loadedLocales = new Set<AppLocale>(['zh-cn']);

const localeLoaders: Record<Exclude<AppLocale, 'zh-cn'>, () => Promise<{ default: LocaleMessages }>> = {
  en: () => import('./locales/en'),
  fr: () => import('./locales/fr'),
  ru: () => import('./locales/ru'),
  es: () => import('./locales/es'),
  ar: () => import('./locales/ar'),
};

const localeLoadPromises = new Map<AppLocale, Promise<void>>();

export const i18n = createI18n({
  legacy: false,
  locale: readInitialLocale(),
  fallbackLocale: 'zh-cn',
  pluralRules: {
    ru(choice: number, choicesLength: number): number {
      if (choice === 0) return choicesLength - 1;
      const abs = Math.abs(choice);
      const mod10 = abs % 10;
      const mod100 = abs % 100;
      const teen = mod100 >= 11 && mod100 <= 14;
      if (!teen && mod10 === 1) return 0;
      if (!teen && mod10 >= 2 && mod10 <= 4) return choicesLength < 3 ? choicesLength - 1 : 1;
      return choicesLength < 3 ? choicesLength - 1 : 2;
    },
    fr(choice: number): number {
      return Math.abs(choice) <= 1 ? 0 : 1;
    },
    ar(choice: number, choicesLength: number): number {
      if (choicesLength < 6) return Math.abs(choice) === 1 ? 0 : choicesLength - 1;
      const n = Math.abs(choice);
      if (n === 0) return 0;
      if (n === 1) return 1;
      if (n === 2) return 2;
      const mod100 = n % 100;
      if (mod100 >= 3 && mod100 <= 10) return 3;
      if (mod100 >= 11 && mod100 <= 99) return 4;
      return 5;
    },
  },
  messages: {
    'zh-cn': zhCn,
  } as Record<AppLocale, LocaleMessages>,
});

export function isLocaleLoaded(locale: AppLocale): boolean {
  return loadedLocales.has(locale);
}

export async function ensureLocaleLoaded(locale: AppLocale): Promise<void> {
  if (locale === 'zh-cn' || loadedLocales.has(locale)) return;
  let pending = localeLoadPromises.get(locale);
  if (!pending) {
    pending = localeLoaders[locale]()
      .then((mod) => {
        i18n.global.setLocaleMessage(locale, mod.default);
        loadedLocales.add(locale);
      })
      .finally(() => {
        localeLoadPromises.delete(locale);
      });
    localeLoadPromises.set(locale, pending);
  }
  await pending;
}
