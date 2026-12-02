import type { Pinia } from 'pinia';
import * as endpoints from '@/api/endpoints';
import type { CourseItem, ScheduleResponse, TermConfig, TimeSlot, UserProfile } from '@/api/types';
import {
  detectCurrentTermAndWeek,
  normalizeSortedNumbers,
  parseDateOnly,
  type CustomCourseItem,
} from '@/domain/scheduleEngine';
import { DEFAULT_SCHOOLS } from '@/domain/schoolDefaults';
import { normalizeLocale } from '@/i18n';
import { normalizeFontKey } from '@/platform/fontLoader';
import {
  GUEST_SCOPE,
  readAccountChunk,
  readCommonSection,
  V4_MIGRATED_SESSION_TOKEN,
  writeAccountChunk,
  writeCommonSection,
  type AccountChunkRecord,
} from '@/platform/localDataStore';
import { makeAccountId, useAuthStore, type StoredAccount } from '@/stores/auth';
import { normalizeBrandColor, normalizeThemeMode } from '@/styles/themes';
import { encryptCredential, isEncryptedCredential } from '@/utils/credentialCrypto';
import { getSafeLocalStorage } from '@/utils/safeStorage';

export { V4_MIGRATED_SESSION_TOKEN };

const V4_FONT_CACHE_DB = 'font_cache';

const V4_LOGIN_USER_KEY = 'login_user';
const V4_COURSE_DATA_KEY = 'course_data';
const V4_CUSTOM_COURSES_KEY = 'schedule_custom_courses';
const V4_SCHEDULE_VIEW_KEY = 'schedule_view';

const V4_SETTINGS_KEYS = [
  'setting_language',
  'setting_theme',
  'setting_font',
  'setting_color',
  'setting_showWeekend',
  'setting_showTeacher',
  'setting_showBorder',
  'setting_showLargeSection',
  'setting_autoUpdate',
  'setting_watermarkEnabled',
  'setting_watermark',
] as const;

const V4_META_KEYS = [
  'localWelcomeVersion',
  'notice_latest',
  'setting_app_type',
  'setting_app_version',
  'setting_app_platform',
  'setting_app_channel',
] as const;

const ALL_V4_KEYS: readonly string[] = [
  V4_LOGIN_USER_KEY,
  V4_COURSE_DATA_KEY,
  V4_CUSTOM_COURSES_KEY,
  V4_SCHEDULE_VIEW_KEY,
  ...V4_SETTINGS_KEYS,
  ...V4_META_KEYS,
];

const ALL_V4_KEY_SET = new Set<string>(ALL_V4_KEYS);

const V4_SCHOOL_ID_MAP: Record<string, string> = {
  hnit_a: 'hnit',
  hnit_b: 'hnit',
  hynu: 'hynu',
  usc: 'usc',
};

interface ParsedV4LoginUser {
  rawSchool: string;
  v5School: string;
  account: string;
  password: string;
  isLoggedIn: boolean;
}

interface PersistedAuthShape {
  activeAccountId: string;
  accounts: StoredAccount[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readV4Snapshot(ls: Storage): Map<string, string> | null {
  let snapshot: Map<string, string> | null = null;
  try {
    const len = typeof ls.length === 'number' ? ls.length : 0;
    if (len === 0) return null;

    if (len <= ALL_V4_KEYS.length && typeof ls.key === 'function') {
      for (let i = 0; i < len; i++) {
        const key = ls.key(i);
        if (!key || !ALL_V4_KEY_SET.has(key)) continue;
        const val = ls.getItem(key);
        if (val !== null) {
          if (!snapshot) snapshot = new Map<string, string>();
          snapshot.set(key, val);
        }
      }
      return snapshot;
    }

    for (const key of ALL_V4_KEYS) {
      const val = ls.getItem(key);
      if (val !== null) {
        if (!snapshot) snapshot = new Map<string, string>();
        snapshot.set(key, val);
      }
    }
  } catch {
    // Silent read failure
  }
  return snapshot;
}

function mapV4SchoolId(rawSchool: string): string {
  const trimmed = rawSchool.trim();
  if (!trimmed) return '';
  return V4_SCHOOL_ID_MAP[trimmed] || trimmed;
}

function parseV4LoginUser(snapshot: ReadonlyMap<string, string>): ParsedV4LoginUser | null {
  const parsed = parseJsonObject(snapshot.get(V4_LOGIN_USER_KEY) ?? null);
  if (!parsed) return null;
  const rawSchool = typeof parsed.school === 'string' ? parsed.school.trim() : '';
  const v5School = mapV4SchoolId(rawSchool);
  const account = typeof parsed.account === 'string' ? parsed.account.trim() : '';
  const password = typeof parsed.password === 'string' ? parsed.password : '';
  const isLoggedIn = parsed.isLoggedIn !== false;
  if (!v5School || !account) return null;
  return {
    rawSchool,
    v5School,
    account,
    password,
    isLoggedIn,
  };
}

function parseV4BoolSetting(raw: string | null, fallback: boolean): boolean {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return fallback;
}

function readV4Settings(snapshot: ReadonlyMap<string, string>): Record<string, unknown> | null {
  const hasAny = V4_SETTINGS_KEYS.some((key) => snapshot.has(key));
  if (!hasAny) return null;

  const rawWatermark = snapshot.get('setting_watermark');
  return {
    theme: normalizeThemeMode(snapshot.get('setting_theme') ?? null),
    color: normalizeBrandColor(snapshot.get('setting_color') ?? null),
    font: normalizeFontKey(snapshot.get('setting_font') ?? null),
    language: normalizeLocale(snapshot.get('setting_language') ?? null),
    autoUpdate: parseV4BoolSetting(snapshot.get('setting_autoUpdate') ?? null, false),
    showWeekend: parseV4BoolSetting(snapshot.get('setting_showWeekend') ?? null, true),
    showTeacher: parseV4BoolSetting(snapshot.get('setting_showTeacher') ?? null, true),
    showGridLines: parseV4BoolSetting(snapshot.get('setting_showBorder') ?? null, true),
    showSectionTime: true,
    largeSection: parseV4BoolSetting(snapshot.get('setting_showLargeSection') ?? null, true),
    watermarkEnabled: parseV4BoolSetting(snapshot.get('setting_watermarkEnabled') ?? null, true),
    watermark: typeof rawWatermark === 'string' ? rawWatermark : '',
    watermarkOpacity: 15,
    wallpaperEnabled: false,
    wallpaperOpacity: 25,
    wallpaperBlur: 25,
  };
}

function readV4ScheduleView(
  snapshot: ReadonlyMap<string, string>
): 'weekView' | 'dayView' | 'semesterView' | null {
  const raw = snapshot.get(V4_SCHEDULE_VIEW_KEY);
  if (raw === 'weekView' || raw === 'dayView' || raw === 'semesterView') {
    return raw;
  }
  return null;
}

function deriveMergeableSections(timeSlots: TimeSlot[]): string[] {
  const groups = new Map<number, number[]>();
  for (const slot of timeSlots) {
    if (slot.periodGroup < 1) continue;
    const list = groups.get(slot.periodGroup) || [];
    list.push(slot.section);
    groups.set(slot.periodGroup, list);
  }
  return Array.from(groups.keys())
    .sort((a, b) => a - b)
    .map((group) => (groups.get(group) || []).sort((a, b) => a - b))
    .filter((sections) => sections.length >= 2)
    .map((sections) => `${sections[0]}-${sections[sections.length - 1]}`);
}

function convertV4TimeSlots(rawSlots: unknown): TimeSlot[] {
  if (!Array.isArray(rawSlots)) return [];
  const slots: TimeSlot[] = [];
  for (const item of rawSlots) {
    if (!isPlainObject(item)) continue;
    const section = parseInt(String(item.section ?? ''), 10);
    if (!Number.isFinite(section) || section < 1) continue;
    slots.push({
      section,
      start: typeof item.start === 'string' ? item.start : '',
      end: typeof item.end === 'string' ? item.end : '',
      periodGroup: parseInt(String(item.periodGroup ?? 0), 10) || 0,
    });
  }
  return slots.sort((a, b) => a.section - b.section);
}

function convertV4CourseData(snapshot: ReadonlyMap<string, string>): {
  data: ScheduleResponse;
  selectedTermId: string;
  cachedAt: number;
} | null {
  const parsed = parseJsonObject(snapshot.get(V4_COURSE_DATA_KEY) ?? null);
  if (!parsed) return null;

  const rawTerms = isPlainObject(parsed.terms) ? parsed.terms : null;
  const rawCoursesByHash = isPlainObject(parsed.coursesByHash) ? parsed.coursesByHash : null;
  if (!rawTerms || !rawCoursesByHash) return null;

  const terms: TermConfig[] = [];
  for (const [termKey, rawTermVal] of Object.entries(rawTerms)) {
    if (!isPlainObject(rawTermVal)) continue;
    const termId =
      typeof rawTermVal.termId === 'string' && rawTermVal.termId.trim()
        ? rawTermVal.termId.trim()
        : termKey.trim();
    if (!termId) continue;

    const parsedTotalWeeks = parseInt(String(rawTermVal.totalWeeks ?? ''), 10);
    const totalWeeks = Number.isFinite(parsedTotalWeeks) && parsedTotalWeeks > 0 ? parsedTotalWeeks : 20;
    const rawStartDate = typeof rawTermVal.startDate === 'string' ? rawTermVal.startDate.trim() : '';
    const startDate = parseDateOnly(rawStartDate) ? rawStartDate : undefined;
    const timeSlots = convertV4TimeSlots(rawTermVal.timeSlots);
    const mergeableSections = Array.isArray(rawTermVal.mergeableSections)
      ? rawTermVal.mergeableSections.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : deriveMergeableSections(timeSlots);

    terms.push({
      termId,
      ...(startDate ? { startDate } : {}),
      totalWeeks,
      timeSlots,
      mergeableSections,
    });
  }

  if (terms.length === 0) return null;

  const orderedHashes: string[] = [];
  const seenHashes = new Set<string>();
  const rawHashesByTerm = isPlainObject(parsed.courseHashesByTerm) ? parsed.courseHashesByTerm : null;
  if (rawHashesByTerm) {
    for (const hashList of Object.values(rawHashesByTerm)) {
      if (!Array.isArray(hashList)) continue;
      for (const h of hashList) {
        if (typeof h === 'string' && h && !seenHashes.has(h) && isPlainObject(rawCoursesByHash[h])) {
          seenHashes.add(h);
          orderedHashes.push(h);
        }
      }
    }
  }
  for (const h of Object.keys(rawCoursesByHash)) {
    if (h && !seenHashes.has(h) && isPlainObject(rawCoursesByHash[h])) {
      seenHashes.add(h);
      orderedHashes.push(h);
    }
  }

  const courses: CourseItem[] = [];
  for (const hash of orderedHashes) {
    const rawCourse = rawCoursesByHash[hash];
    if (!isPlainObject(rawCourse)) continue;
    const termId = typeof rawCourse.termId === 'string' ? rawCourse.termId.trim() : '';
    const weekday = parseInt(String(rawCourse.weekday ?? ''), 10);
    if (!termId || !Number.isFinite(weekday) || weekday < 1 || weekday > 7) continue;

    const rawId = typeof rawCourse.rawId === 'string' ? rawCourse.rawId.trim() : '';
    courses.push({
      id: hash,
      termId,
      ...(rawId ? { courseCode: rawId } : {}),
      name: typeof rawCourse.name === 'string' ? rawCourse.name : '',
      teacher: typeof rawCourse.teacher === 'string' ? rawCourse.teacher : '',
      location: typeof rawCourse.location === 'string' ? rawCourse.location : '',
      weekday,
      sections: normalizeSortedNumbers(rawCourse.sections),
      weeks: normalizeSortedNumbers(rawCourse.weeks),
    });
  }

  const detected = detectCurrentTermAndWeek(terms);
  const currentTermId = detected.termId || terms[0]!.termId;

  return {
    data: {
      currentTermId,
      activeTermId: currentTermId,
      terms,
      availableTerms: terms.map((term) => ({ termId: term.termId })),
      courses,
    },
    selectedTermId: currentTermId,
    cachedAt: Date.now(),
  };
}

function sanitizeCustomCourseItem(raw: unknown, fallbackTermId: string): CustomCourseItem | null {
  if (!isPlainObject(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id) return null;
  const termId =
    typeof raw.termId === 'string' && raw.termId.trim() ? raw.termId.trim() : fallbackTermId.trim();
  if (!termId) return null;

  const type = raw.type === 'override' ? 'override' : 'add';
  const rawWd = Number(raw.weekday);
  const rawUpdated = Number(raw.updatedAt ?? 0);

  return {
    id,
    type,
    targetHash: type === 'override' ? String(raw.targetHash || '') : '',
    termId,
    name: typeof raw.name === 'string' ? raw.name : '',
    location: typeof raw.location === 'string' ? raw.location : '',
    teacher: typeof raw.teacher === 'string' ? raw.teacher : '',
    weeks: normalizeSortedNumbers(raw.weeks),
    weekday: Number.isFinite(rawWd) && rawWd >= 0 && rawWd <= 7 ? Math.floor(rawWd) : 0,
    sections: normalizeSortedNumbers(raw.sections),
    updatedAt: Number.isFinite(rawUpdated) ? rawUpdated : 0,
  };
}

function readV4CustomCourses(
  snapshot: ReadonlyMap<string, string>,
  rawSchool: string,
  v5School: string
): CustomCourseItem[] {
  const parsed = parseJsonObject(snapshot.get(V4_CUSTOM_COURSES_KEY) ?? null);
  if (!parsed) return [];

  const deduped = new Map<string, CustomCourseItem>();
  for (const [bucketSchool, termMap] of Object.entries(parsed)) {
    const matchesSchool = bucketSchool === rawSchool || mapV4SchoolId(bucketSchool) === v5School;
    if (!matchesSchool || !isPlainObject(termMap)) continue;

    for (const [termKey, list] of Object.entries(termMap)) {
      if (!Array.isArray(list)) continue;
      for (const rawItem of list) {
        const clean = sanitizeCustomCourseItem(rawItem, termKey);
        if (!clean) continue;
        const prev = deduped.get(clean.id);
        if (!prev || clean.updatedAt >= prev.updatedAt) {
          deduped.set(clean.id, clean);
        }
      }
    }
  }

  return Array.from(deduped.values());
}

function readNormalizedV5Auth(): PersistedAuthShape {
  const raw = readCommonSection<unknown>('auth', null);
  if (!isPlainObject(raw)) {
    return { activeAccountId: '', accounts: [] };
  }
  const accounts: StoredAccount[] = [];
  if (Array.isArray(raw.accounts)) {
    for (const item of raw.accounts) {
      if (isPlainObject(item) && typeof item.id === 'string' && item.id) {
        accounts.push(item as unknown as StoredAccount);
      }
    }
  }
  const activeAccountId = typeof raw.activeAccountId === 'string' ? raw.activeAccountId : '';
  return { activeAccountId, accounts };
}

function cleanupV4Keys(ls: Storage, snapshot: ReadonlyMap<string, string>): void {
  for (const key of snapshot.keys()) {
    try {
      ls.removeItem(key);
    } catch {
      // Ignore per-key removal error
    }
  }
}

function deleteV4FontCacheSilently(): void {
  try {
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
      const req = indexedDB.deleteDatabase(V4_FONT_CACHE_DB);
      req.onerror = () => undefined;
      req.onblocked = () => undefined;
    }
  } catch {
    // Silent cleanup
  }
}

function applyAccountUpgrade(
  accountId: string,
  pinia: Pinia | undefined,
  patch: {
    encryptedCredential?: string;
    sessionToken?: string;
    expiresAt?: number;
    user?: UserProfile | null;
  }
): void {
  try {
    if (pinia && 'auth' in pinia.state.value) {
      useAuthStore(pinia).applyMigratedAccountUpgrade(accountId, {
        ...patch,
        expectedPlaceholderToken: V4_MIGRATED_SESSION_TOKEN,
      });
      return;
    }

    const persisted = readNormalizedV5Auth();
    let changed = false;
    const nextPersisted = persisted.accounts.map((acc) => {
      if (acc.id !== accountId) return acc;
      const updated: StoredAccount = { ...acc };
      let rowChanged = false;

      if (
        patch.encryptedCredential &&
        isEncryptedCredential(patch.encryptedCredential) &&
        !isEncryptedCredential(acc.encryptedCredential)
      ) {
        updated.encryptedCredential = patch.encryptedCredential;
        rowChanged = true;
      }

      const nextToken = patch.sessionToken?.trim() || '';
      if (nextToken && (!acc.sessionToken || acc.sessionToken === V4_MIGRATED_SESSION_TOKEN)) {
        updated.sessionToken = nextToken;
        if (typeof patch.expiresAt === 'number' && patch.expiresAt > 0) {
          updated.expiresAt = patch.expiresAt;
        }
        if (patch.user) {
          updated.user = patch.user;
        }
        rowChanged = true;
      }

      if (!rowChanged) return acc;
      changed = true;
      return updated;
    });
    if (changed) {
      writeCommonSection('auth', {
        activeAccountId: persisted.activeAccountId,
        accounts: nextPersisted,
      });
    }
  } catch {
    // Silent background update
  }
}

let pendingV4UpgradePromise: Promise<void> | null = null;

/**
 * Wait for any in-flight background v4 credential encryption / session upgrade started during boot.
 */
export function waitForPendingV4Migration(): Promise<void> {
  return pendingV4UpgradePromise ?? Promise.resolve();
}

async function upgradeV4CredentialSilently(
  input: {
    accountId: string;
    school: string;
    account: string;
    password: string;
  },
  pinia?: Pinia
): Promise<void> {
  try {
    if (!input.password || typeof fetch !== 'function' || !globalThis.crypto?.subtle) {
      return;
    }

    const encrypted = await encryptCredential({
      school: input.school,
      account: input.account,
      password: input.password,
    });
    if (!encrypted) return;

    applyAccountUpgrade(input.accountId, pinia, { encryptedCredential: encrypted });

    const knownSchools =
      pinia && 'auth' in pinia.state.value ? useAuthStore(pinia).schools : DEFAULT_SCHOOLS;
    const schoolMeta =
      knownSchools.find((s) => s.id === input.school) ||
      DEFAULT_SCHOOLS.find((s) => s.id === input.school);
    if (!schoolMeta || schoolMeta.requiresCaptcha) {
      return;
    }

    const res = await endpoints.login({ encryptedCredential: encrypted });
    if (!res?.sessionToken) return;

    applyAccountUpgrade(input.accountId, pinia, {
      sessionToken: res.sessionToken,
      expiresAt: res.expiresAt,
      encryptedCredential: encrypted,
      user: res.user || null,
    });
  } catch {
    // Never surface background migration failures
  }
}

/**
 * Silently migrate legacy v4 `localStorage` data and `font_cache` IndexedDB to v5 format.
 * Never throws or emits user-visible errors.
 */
export function migrateV4DataSilently(pinia?: Pinia): Promise<void> {
  try {
    const ls = getSafeLocalStorage();
    if (!ls) {
      return Promise.resolve();
    }

    const snapshot = readV4Snapshot(ls);
    if (!snapshot) {
      return Promise.resolve();
    }

    const loginUser = snapshot.has(V4_LOGIN_USER_KEY) ? parseV4LoginUser(snapshot) : null;
    const isMigratedLogin = Boolean(loginUser && loginUser.isLoggedIn);
    const targetAccountId = isMigratedLogin
      ? makeAccountId(loginUser!.v5School, loginUser!.account)
      : '';
    const targetScope = targetAccountId || GUEST_SCOPE;

    let authOk = true;
    let addedNewAccount = false;

    if (isMigratedLogin && targetAccountId) {
      const existingAuth = readNormalizedV5Auth();
      const hasExistingAccount = existingAuth.accounts.some((item) => item.id === targetAccountId);
      const nextAccounts = hasExistingAccount
        ? existingAuth.accounts
        : [
            ...existingAuth.accounts,
            {
              id: targetAccountId,
              kind: 'jw' as const,
              school: loginUser!.v5School,
              account: loginUser!.account,
              sessionToken: V4_MIGRATED_SESSION_TOKEN,
              expiresAt: 0,
              encryptedCredential: '',
              user: {
                school: loginUser!.v5School,
                studentId: loginUser!.account,
              },
              lastActiveAt: Date.now(),
            },
          ];

      const hasValidActive =
        Boolean(existingAuth.activeAccountId) &&
        nextAccounts.some((item) => item.id === existingAuth.activeAccountId);
      const nextActiveId = hasValidActive ? existingAuth.activeAccountId : targetAccountId;

      if (!hasExistingAccount || nextActiveId !== existingAuth.activeAccountId) {
        authOk = writeCommonSection('auth', {
          activeAccountId: nextActiveId,
          accounts: nextAccounts,
        });
      }
      addedNewAccount = !hasExistingAccount && authOk;
    }

    const hasSettings = V4_SETTINGS_KEYS.some((key) => snapshot.has(key));
    const hasScheduleView = snapshot.has(V4_SCHEDULE_VIEW_KEY);
    const hasCourseData = Boolean(isMigratedLogin && targetAccountId && snapshot.has(V4_COURSE_DATA_KEY));
    const hasCustomCourses = Boolean(
      isMigratedLogin && targetAccountId && snapshot.has(V4_CUSTOM_COURSES_KEY)
    );

    let chunkOk = true;
    if (hasSettings || hasScheduleView || hasCourseData || hasCustomCourses) {
      const existingChunk = readAccountChunk(targetScope);
      const nextChunk: AccountChunkRecord = { ...existingChunk };
      let chunkModified = false;

      if (hasSettings && !nextChunk.settings) {
        const migratedSettings = readV4Settings(snapshot);
        if (migratedSettings) {
          nextChunk.settings = migratedSettings;
          chunkModified = true;
        }
      }

      if (hasScheduleView && !nextChunk.scheduleView) {
        const migratedView = readV4ScheduleView(snapshot);
        if (migratedView) {
          nextChunk.scheduleView = migratedView;
          chunkModified = true;
        }
      }

      if (hasCourseData && !nextChunk.scheduleCache) {
        const migratedCache = convertV4CourseData(snapshot);
        if (migratedCache) {
          nextChunk.scheduleCache = migratedCache;
          chunkModified = true;
        }
      }

      if (hasCustomCourses && loginUser) {
        const migratedCustom = readV4CustomCourses(
          snapshot,
          loginUser.rawSchool,
          loginUser.v5School
        );
        if (migratedCustom.length > 0) {
          const existingCustom = Array.isArray(nextChunk.customCourses)
            ? nextChunk.customCourses
            : [];
          const existingIds = new Set<string>();
          for (const item of existingCustom) {
            if (isPlainObject(item) && typeof item.id === 'string' && item.id) {
              existingIds.add(item.id);
            }
          }
          const mergedCustom = [...existingCustom];
          let customAdded = false;
          for (const item of migratedCustom) {
            if (!existingIds.has(item.id)) {
              existingIds.add(item.id);
              mergedCustom.push(item);
              customAdded = true;
            }
          }
          if (customAdded) {
            nextChunk.customCourses = mergedCustom;
            chunkModified = true;
          }
        }
      }

      chunkOk = chunkModified ? writeAccountChunk(targetScope, nextChunk) : true;
    }

    if (authOk && chunkOk) {
      cleanupV4Keys(ls, snapshot);
    }
    deleteV4FontCacheSilently();

    if (addedNewAccount && loginUser?.password && targetAccountId) {
      const task = upgradeV4CredentialSilently(
        {
          accountId: targetAccountId,
          school: loginUser.v5School,
          account: loginUser.account,
          password: loginUser.password,
        },
        pinia
      ).finally(() => {
        if (pendingV4UpgradePromise === task) {
          pendingV4UpgradePromise = null;
        }
      });
      pendingV4UpgradePromise = task;
      return task;
    }
  } catch {
    // Silent failure guarantee
  }

  return Promise.resolve();
}
