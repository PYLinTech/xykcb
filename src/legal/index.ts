import { normalizeLocale, type AppLocale } from '@/i18n';
import type { LegalDocSet } from './types';

export type {
  LegalBullet,
  LegalDocKey,
  LegalDocSet,
  LegalDocument,
  LegalSection,
} from './types';

const legalDocCache = new Map<AppLocale, LegalDocSet>();

async function importLegalDocsForLocale(locale: AppLocale): Promise<LegalDocSet> {
  switch (locale) {
    case 'en': {
      const mod = await import('./enLegal');
      return mod.EN_LEGAL_DOCS;
    }
    case 'fr': {
      const mod = await import('./frLegal');
      return mod.FR_LEGAL_DOCS;
    }
    case 'ru': {
      const mod = await import('./ruLegal');
      return mod.RU_LEGAL_DOCS;
    }
    case 'es': {
      const mod = await import('./esLegal');
      return mod.ES_LEGAL_DOCS;
    }
    case 'ar': {
      const mod = await import('./arLegal');
      return mod.AR_LEGAL_DOCS;
    }
    case 'zh-cn':
    default: {
      const mod = await import('./zhCnLegal');
      return mod.ZH_CN_LEGAL_DOCS;
    }
  }
}

export function getCachedLegalDocs(locale?: string | null): LegalDocSet | null {
  return legalDocCache.get(normalizeLocale(locale)) ?? null;
}

export async function loadLegalDocs(locale?: string | null): Promise<LegalDocSet> {
  const normalized = normalizeLocale(locale);
  const cached = legalDocCache.get(normalized);
  if (cached) return cached;

  const docs = await importLegalDocsForLocale(normalized);
  legalDocCache.set(normalized, docs);
  return docs;
}
