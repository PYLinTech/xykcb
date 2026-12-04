import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GradeItem } from '@/api/types';
import { buildDutyCellKey, buildDutySlots, type DutyMember } from '@/domain/dutyScheduler';
import { DEFAULT_SCHOOLS, resolveSchoolName } from '@/domain/schoolDefaults';
import {
  SUPPORTED_LOCALES,
  ensureLocaleLoaded,
  getLocaleDir,
  i18n,
  isLocaleLoaded,
  isRtlLocale,
  normalizeLocale,
  toBcp47Locale,
  type AppLocale,
} from '@/i18n';
import zhCn from '@/i18n/locales/zh-cn';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { getAccountAvatarInitial } from '@/utils/accountDisplay';
import { buildDutyFreeTimeXlsxBytes, buildDutyXlsxBytes } from '@/utils/exportDuty';
import { buildGradesXlsxBytes } from '@/utils/exportGrades';

function flattenMessages(obj: unknown, prefix = ''): Map<string, unknown> {
  const result = new Map<string, unknown>();
  if (Array.isArray(obj)) {
    result.set(prefix, obj);
    return result;
  }
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      const nextKey = prefix ? `${prefix}.${k}` : k;
      if (Array.isArray(v) || typeof v !== 'object' || v === null) {
        result.set(nextKey, v);
      } else {
        for (const [subKey, subVal] of flattenMessages(v, nextKey)) {
          result.set(subKey, subVal);
        }
      }
    }
  }
  return result;
}

function extractPlaceholders(text: string): string[] {
  const matches = text.match(/\{[a-zA-Z0-9_]+\}/g) ?? [];
  return [...new Set(matches)].sort();
}

function parseZipEntries(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, string>();
  let offset = 0;

  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const text = decoder.decode(bytes.subarray(dataStart, dataStart + compSize));
    entries.set(name, text);
    offset = dataStart + compSize;
  }

  return entries;
}

function extractSheetNames(workbookXml: string): string[] {
  const names: string[] = [];
  const regex = /<sheet[^>]*\sname="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(workbookXml)) !== null) {
    names.push(m[1]);
  }
  return names;
}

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

describe('multi-language localization and RTL support', () => {
  beforeEach(() => {
    ensureLocalStorageMock();
    window.localStorage.clear();
  });

  afterEach(() => {
    i18n.global.locale.value = 'zh-cn';
    if (typeof document !== 'undefined') {
      document.documentElement.lang = 'zh-CN';
      document.documentElement.dir = 'ltr';
    }
  });

  it('normalizes locale codes, resolves BCP-47 tags, and reports RTL direction accurately', () => {
    expect(normalizeLocale('zh-cn')).toBe('zh-cn');
    expect(normalizeLocale('zh-CN')).toBe('zh-cn');
    expect(normalizeLocale('zh_CN')).toBe('zh-cn');
    expect(normalizeLocale('en')).toBe('en');
    expect(normalizeLocale('en-US')).toBe('en');
    expect(normalizeLocale('fr')).toBe('fr');
    expect(normalizeLocale('fr-CA')).toBe('fr');
    expect(normalizeLocale('ru')).toBe('ru');
    expect(normalizeLocale('ru-RU')).toBe('ru');
    expect(normalizeLocale('es')).toBe('es');
    expect(normalizeLocale('es-MX')).toBe('es');
    expect(normalizeLocale('ar')).toBe('ar');
    expect(normalizeLocale('ar-SA')).toBe('ar');
    expect(normalizeLocale('ar_EG')).toBe('ar');
    expect(normalizeLocale('')).toBe('zh-cn');
    expect(normalizeLocale(undefined)).toBe('zh-cn');
    expect(normalizeLocale('ja-JP')).toBe('zh-cn');

    expect(toBcp47Locale('zh-cn')).toBe('zh-CN');
    expect(toBcp47Locale('en')).toBe('en');
    expect(toBcp47Locale('fr')).toBe('fr');
    expect(toBcp47Locale('ru')).toBe('ru');
    expect(toBcp47Locale('es')).toBe('es');
    expect(toBcp47Locale('ar')).toBe('ar');

    expect(isRtlLocale('ar')).toBe(true);
    expect(isRtlLocale('ar-AE')).toBe(true);
    expect(getLocaleDir('ar')).toBe('rtl');
    for (const loc of ['zh-cn', 'en', 'fr', 'ru', 'es'] as const) {
      expect(isRtlLocale(loc)).toBe(false);
      expect(getLocaleDir(loc)).toBe('ltr');
    }
  });

  it('loads all 6 locales with identical key schemas, valid placeholders, and native language labels', async () => {
    const masterFlat = flattenMessages(zhCn);
    const allowedEmptyKeys = new Set(['features.teachingProgress.weekSuffix']);
    const expectedEndonyms = {
      zhCn: '简体中文',
      en: 'English',
      fr: 'Français',
      ru: 'Русский',
      es: 'Español',
      ar: 'العربية',
    };

    for (const loc of SUPPORTED_LOCALES) {
      await ensureLocaleLoaded(loc);
      expect(isLocaleLoaded(loc)).toBe(true);

      const messages = i18n.global.getLocaleMessage(loc) as Record<string, unknown>;
      const flat = flattenMessages(messages);

      expect([...flat.keys()].sort()).toEqual([...masterFlat.keys()].sort());

      for (const [key, masterVal] of masterFlat.entries()) {
        const val = flat.get(key);
        if (Array.isArray(masterVal)) {
          expect(Array.isArray(val), `${loc}.${key} should be array`).toBe(true);
          expect((val as unknown[]).length, `${loc}.${key} length`).toBe(masterVal.length);
          for (const item of val as unknown[]) {
            expect(typeof item).toBe('string');
            expect((item as string).trim().length, `${loc}.${key} array item non-empty`).toBeGreaterThan(0);
          }
        } else if (typeof masterVal === 'string') {
          expect(typeof val, `${loc}.${key} should be string`).toBe('string');
          const str = val as string;
          if (!allowedEmptyKeys.has(key)) {
            expect(str.trim().length, `${loc}.${key} should not be empty`).toBeGreaterThan(0);
          }

          const masterPlaceholders = extractPlaceholders(masterVal);
          if (key === 'mine.duty.exportConfirmBtn' && loc !== 'zh-cn') {
            const branches = str.split('|').map((s) => s.trim());
            expect(branches.length).toBeGreaterThan(1);
            for (const branch of branches) {
              const branchPlaceholders = extractPlaceholders(branch);
              if (loc === 'ar') {
                expect(
                  branchPlaceholders.length === 0 ||
                    JSON.stringify(branchPlaceholders) === JSON.stringify(masterPlaceholders),
                  `${loc}.${key} branch "${branch}"`
                ).toBe(true);
              } else {
                expect(branchPlaceholders, `${loc}.${key} branch "${branch}"`).toEqual(
                  masterPlaceholders
                );
              }
            }
          } else {
            expect(extractPlaceholders(str), `${loc}.${key} placeholders`).toEqual(
              masterPlaceholders
            );
          }
        }
      }

      const mineLang = (messages as typeof zhCn).mine.language;
      expect(mineLang).toEqual(expectedEndonyms);
    }
  });

  it('renders accurate singular/plural forms for exportConfirmBtn in en, fr, ru, es, ar', async () => {
    for (const loc of SUPPORTED_LOCALES) {
      await ensureLocaleLoaded(loc);
    }

    i18n.global.locale.value = 'en';
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 1 }, 1)).toBe('Export 1 file');
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 2 }, 2)).toBe('Export 2 files');

    i18n.global.locale.value = 'fr';
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 1 }, 1)).toBe('Exporter 1 fichier');
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 2 }, 2)).toBe('Exporter 2 fichiers');

    i18n.global.locale.value = 'ru';
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 1 }, 1)).toBe(
      'Экспортировать 1 файл'
    );
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 21 }, 21)).toBe(
      'Экспортировать 21 файл'
    );
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 2 }, 2)).toBe(
      'Экспортировать 2 файла'
    );
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 22 }, 22)).toBe(
      'Экспортировать 22 файла'
    );
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 5 }, 5)).toBe(
      'Экспортировать 5 файлов'
    );
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 11 }, 11)).toBe(
      'Экспортировать 11 файлов'
    );

    i18n.global.locale.value = 'es';
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 1 }, 1)).toBe(
      'Exportar 1 archivo'
    );
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 3 }, 3)).toBe(
      'Exportar 3 archivos'
    );

    i18n.global.locale.value = 'ar';
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 1 }, 1)).toBe('تصدير ملف واحد');
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 2 }, 2)).toBe('تصدير ملفين');
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 3 }, 3)).toBe('تصدير 3 ملفات');
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 10 }, 10)).toBe('تصدير 10 ملفات');
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 11 }, 11)).toBe('تصدير 11 ملفاً');
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 25 }, 25)).toBe('تصدير 25 ملفاً');
    expect(i18n.global.t('mine.duty.exportConfirmBtn', { count: 100 }, 100)).toBe('تصدير 100 ملف');
  });

  it('switches language via settingsStore and updates i18n, document.lang, document.dir, and document.title', async () => {
    setActivePinia(createPinia());
    const settingsStore = useSettingsStore();

    for (const loc of ['en', 'fr', 'ru', 'es', 'ar'] as AppLocale[]) {
      await ensureLocaleLoaded(loc);
      settingsStore.setLanguage(loc);
      expect(i18n.global.locale.value).toBe(loc);
      expect(document.documentElement.lang).toBe(toBcp47Locale(loc));
      expect(document.documentElement.dir).toBe(loc === 'ar' ? 'rtl' : 'ltr');
      expect(document.title).toBe(i18n.global.t('app.title'));
    }

    settingsStore.setLanguage('zh-cn');
    expect(i18n.global.locale.value).toBe('zh-cn');
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('resolves localized school names across all 6 locales and falls back to English for non-Chinese locales', () => {
    for (const school of DEFAULT_SCHOOLS) {
      expect(resolveSchoolName(school, 'zh-cn')).toBe(school.name['zh-cn']);
      expect(resolveSchoolName(school, 'en')).toBe(school.name.en);
      expect(resolveSchoolName(school, 'fr')).toBe(school.name.fr);
      expect(resolveSchoolName(school, 'ru')).toBe(school.name.ru);
      expect(resolveSchoolName(school, 'es')).toBe(school.name.es);
      expect(resolveSchoolName(school, 'ar')).toBe(school.name.ar);
    }

    const customSchool = {
      id: 'demo',
      name: { 'zh-cn': '示例大学', en: 'Demo University' },
      loginType: 'password' as const,
      requiresCaptcha: false,
      capabilities: [],
    };
    expect(resolveSchoolName(customSchool, 'fr')).toBe('Demo University');
    expect(resolveSchoolName(customSchool, 'ru')).toBe('Demo University');
    expect(resolveSchoolName(customSchool, 'es')).toBe('Demo University');
    expect(resolveSchoolName(customSchool, 'ar')).toBe('Demo University');
    expect(resolveSchoolName(customSchool, 'zh-cn')).toBe('示例大学');
  });

  it('exports localized Grades and Duty Excel workbooks with valid sheet names across all 6 locales', () => {
    const items: GradeItem[] = [
      {
        courseCode: 'CS101',
        courseName: 'Algorithms',
        termId: '2025-2026-1',
        credit: '3.0',
        score: '95',
        gpa: '4.5',
      },
    ];
    const slots = buildDutySlots('large', 1);
    const member: DutyMember = {
      id: 'm1',
      fingerprint: 'm1',
      name: 'Alice',
      version: 5,
      termId: '2025-2026-1',
      startDate: '2026-05-18',
      totalWeeks: 20,
      maxSections: 10,
      scopeWeek: 0,
      runs: [],
      source: 'qr',
      importedAt: Date.now(),
    };
    const cellKey = buildDutyCellKey(1, slots[0].key);

    for (const loc of SUPPORTED_LOCALES) {
      const gradesBytes = buildGradesXlsxBytes({ items, locale: loc });
      const gradesEntries = parseZipEntries(gradesBytes);
      const gradesWb = gradesEntries.get('xl/workbook.xml') || '';
      const gradesSheet = gradesEntries.get('xl/worksheets/sheet1.xml') || '';
      const gradeSheetNames = extractSheetNames(gradesWb);
      expect(gradeSheetNames.length).toBe(1);
      expect(gradeSheetNames[0].length).toBeLessThanOrEqual(31);
      expect(gradeSheetNames[0]).not.toMatch(/[\\/?*[\]:]/);

      const dutyBytes = buildDutyXlsxBytes({
        title: 'Roster',
        subtitle: 'Sub',
        slots,
        weekdays: [1],
        weekdayLabels: { 1: 'Mon' },
        members: [member],
        assignments: { [cellKey]: ['m1'] },
        targetWeeks: [1, 2],
        weekRosters: [
          { week: 1, assignments: { [cellKey]: ['m1'] } },
          { week: 2, assignments: {} },
        ],
        startDate: '2026-05-18',
        locale: loc,
      });
      const dutyEntries = parseZipEntries(dutyBytes);
      const dutyWb = dutyEntries.get('xl/workbook.xml') || '';
      const dutySheet1 = dutyEntries.get('xl/worksheets/sheet1.xml') || '';
      const dutySummary = dutyEntries.get('xl/worksheets/sheet3.xml') || '';
      for (const name of extractSheetNames(dutyWb)) {
        expect(name.length).toBeLessThanOrEqual(31);
        expect(name).not.toMatch(/[\\/?*[\]:]/);
      }

      const freeBytes = buildDutyFreeTimeXlsxBytes({
        title: 'Free',
        subtitle: 'Sub',
        slots,
        weekdays: [1],
        weekdayLabels: { 1: 'Mon' },
        members: [member],
        assignments: {},
        targetWeeks: [1],
        locale: loc,
      });
      const freeEntries = parseZipEntries(freeBytes);
      const freeWb = freeEntries.get('xl/workbook.xml') || '';
      const freeSheet1 = freeEntries.get('xl/worksheets/sheet1.xml') || '';
      const freeSummary = freeEntries.get('xl/worksheets/sheet2.xml') || '';
      for (const name of extractSheetNames(freeWb)) {
        expect(name.length).toBeLessThanOrEqual(31);
        expect(name).not.toMatch(/[\\/?*[\]:]/);
      }

      if (loc !== 'zh-cn') {
        for (const xml of [
          gradesWb,
          gradesSheet,
          dutyWb,
          dutySheet1,
          dutySummary,
          freeWb,
          freeSheet1,
          freeSummary,
        ]) {
          expect(xml).not.toMatch(/[\u4e00-\u9fff]/);
        }
      }
      if (loc === 'ar') {
        expect(gradesWb).toContain('الدرجات');
        expect(dutySummary).toContain('إحصاء المناوبات');
        expect(freeSummary).toContain('إحصاء أوقات الفراغ');
      }
    }
  });

  it('uses active locale fallbacks for avatar initial and blank local account name', async () => {
    setActivePinia(createPinia());
    const authStore = useAuthStore();

    for (const loc of SUPPORTED_LOCALES) {
      await ensureLocaleLoaded(loc);
      i18n.global.locale.value = loc;

      const expectedInitial = Array.from(i18n.global.t('app.title'))[0] || 'X';
      expect(getAccountAvatarInitial({ account: '', user: null })).toBe(expectedInitial);
      if (loc !== 'zh-cn') {
        expect(getAccountAvatarInitial({ account: '', user: null })).not.toBe('小');
      }

      const created = authStore.createLocalAccount({ name: '   ' });
      expect(created.user?.name).toBe(i18n.global.t('mine.accounts.localAccountLabel'));
      if (loc !== 'zh-cn') {
        expect(created.user?.name).not.toBe('本地账号');
      }
    }
  });
});
