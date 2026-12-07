import type { TermConfig } from '@/api/types';
import { safeStorageGet, safeStorageKeys, safeStorageRemove, safeStorageSet } from '@/utils/safeStorage';

export const COMMON_STORAGE_KEY = 'xykcb:common';
const ACCOUNT_STORAGE_PREFIX = 'xykcb:account:';
const WALLPAPER_STORAGE_PREFIX = 'xykcb:wallpaper:';
export const GUEST_SCOPE = '__guest__';
export const V4_MIGRATED_SESSION_TOKEN = 'v4-migrated';

const STORAGE_SCHEMA_VERSION = 1;

type CommonSectionName = 'auth' | 'schools' | 'couple' | 'guest' | 'onboarding';
type AccountSectionName =
  | 'settings'
  | 'scheduleView'
  | 'scheduleCache'
  | 'bootSnapshot'
  | 'localTerms'
  | 'customCourses'
  | 'dutyHelper'
  | 'wallpaper';

export interface BootSnapshotRow {
  lb: string;
  st?: string;
  et?: string;
  secs: number[];
}

export interface BootSnapshotCourse {
  n: string;
  l?: string;
  t?: string;
  d: number;
  s: number[];
  w: number[];
  c: string;
  p?: 1 | 2;
}

export interface ScheduleBootSnapshot {
  v: 1;
  termId: string;
  termName: string;
  startDate: string;
  weekStartDay?: 1 | 7;
  totalWeeks: number;
  view: 'weekView' | 'dayView' | 'semesterView';
  selectedWeek: number | 'all';
  showWeekend: boolean;
  showGridLines: boolean;
  showSectionTime: boolean;
  showTeacher: boolean;
  largeSection: boolean;
  rows: BootSnapshotRow[];
  courses: BootSnapshotCourse[];
}

export interface DutyHelperStoredSection {
  shareLabel?: string | null;
  history?: unknown[];
}

export interface LocalTermsStoredSection {
  currentTermId: string;
  terms: TermConfig[];
}

export interface AccountChunkRecord {
  version?: number;
  settings?: Record<string, unknown>;
  scheduleView?: string;
  scheduleCache?: unknown;
  bootSnapshot?: ScheduleBootSnapshot;
  localTerms?: LocalTermsStoredSection;
  customCourses?: unknown[];
  dutyHelper?: DutyHelperStoredSection;
  wallpaper?: string;
}

interface CommonChunkRecord {
  version?: number;
  auth?: unknown;
  schools?: unknown;
  couple?: unknown;
  guest?: AccountChunkRecord;
  onboarding?: unknown;
}

interface AccountStorageBuckets {
  wallpaper: number;
  schedule: number;
  customCourses: number;
  dutyHelper: number;
  system: number;
  otherAccounts: number;
}

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

/** Measure exact UTF-8 byte length of a string. */
export function measureUtf8Bytes(raw: string): number {
  if (!raw) return 0;
  if (textEncoder) return textEncoder.encode(raw).length;
  let bytes = 0;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

/** Measure UTF-8 byte length of the serialized JSON representation of a value. */
export function measureJsonBytes(value: unknown): number {
  if (value === undefined || value === null) return 0;
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === 'string' ? measureUtf8Bytes(serialized) : 0;
  } catch {
    return 0;
  }
}

/** Normalize an account scope, mapping blank values to `GUEST_SCOPE`. */
export function normalizeAccountScope(scope?: string | null): string {
  const trimmed = typeof scope === 'string' ? scope.trim() : '';
  return !trimmed || trimmed === GUEST_SCOPE ? GUEST_SCOPE : trimmed;
}

function isGuestScope(scope?: string | null): boolean {
  return normalizeAccountScope(scope) === GUEST_SCOPE;
}

/** Return the `localStorage` chunk key for a signed-in account, or `''` for guest. */
export function getAccountStorageKey(accountId?: string | null): string {
  const scope = normalizeAccountScope(accountId);
  if (scope === GUEST_SCOPE) return '';
  return `${ACCOUNT_STORAGE_PREFIX}${scope}`;
}

/** Return the standalone `localStorage` key for an account's (or guest's) wallpaper. */
export function getWallpaperStorageKey(accountId?: string | null): string {
  return `${WALLPAPER_STORAGE_PREFIX}${normalizeAccountScope(accountId)}`;
}

const parsedStorageCache = new Map<string, { raw: string; parsed: Record<string, unknown> }>();

function parsePlainObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function cloneStorageValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cloneStorageValue(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (item !== undefined) {
        out[key] = cloneStorageValue(item);
      }
    }
    return out as T;
  }
  return value;
}

function parseStorageObject(key: string): Record<string, unknown> | null {
  const raw = safeStorageGet(key);
  if (!raw) {
    parsedStorageCache.delete(key);
    return null;
  }
  const cached = parsedStorageCache.get(key);
  if (cached && cached.raw === raw) {
    return cached.parsed;
  }
  const parsed = parsePlainObject(raw);
  if (!parsed) {
    parsedStorageCache.delete(key);
    return null;
  }
  parsedStorageCache.set(key, { raw, parsed });
  return parsed;
}

function hasPopulatedDataKeys(obj: Record<string, unknown>): boolean {
  return Object.keys(obj).some((key) => key !== 'version' && obj[key] !== undefined);
}

function isEmptyDutySection(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return true;
  const record = value as DutyHelperStoredSection;
  const hasLabel = typeof record.shareLabel === 'string' && record.shareLabel.trim().length > 0;
  const hasHistory = Array.isArray(record.history) && record.history.length > 0;
  return !hasLabel && !hasHistory;
}

function isValidLocalTermsSection(value: unknown): value is LocalTermsStoredSection {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Partial<LocalTermsStoredSection>;
  return Array.isArray(candidate.terms) && candidate.terms.length > 0;
}

function isValidBootSnapshot(value: unknown): value is ScheduleBootSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Partial<ScheduleBootSnapshot>;
  return candidate.v === 1 && Array.isArray(candidate.rows) && Array.isArray(candidate.courses);
}

function sanitizeAccountChunk(raw: unknown): AccountChunkRecord {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const source = raw as Record<string, unknown>;
  const chunk: AccountChunkRecord = {};
  if (source.settings && typeof source.settings === 'object' && !Array.isArray(source.settings)) {
    chunk.settings = source.settings as Record<string, unknown>;
  }
  if (typeof source.scheduleView === 'string' && source.scheduleView) {
    chunk.scheduleView = source.scheduleView;
  }
  if (source.scheduleCache !== undefined && source.scheduleCache !== null) {
    chunk.scheduleCache = source.scheduleCache;
  }
  if (isValidBootSnapshot(source.bootSnapshot)) {
    chunk.bootSnapshot = source.bootSnapshot;
  }
  if (isValidLocalTermsSection(source.localTerms)) {
    chunk.localTerms = source.localTerms;
  }
  if (Array.isArray(source.customCourses) && source.customCourses.length > 0) {
    chunk.customCourses = source.customCourses;
  }
  if (!isEmptyDutySection(source.dutyHelper)) {
    chunk.dutyHelper = source.dutyHelper as DutyHelperStoredSection;
  }
  if (typeof source.wallpaper === 'string' && source.wallpaper.length > 0) {
    chunk.wallpaper = source.wallpaper;
  }
  return chunk;
}

function readCommonChunkInternal(): CommonChunkRecord {
  const parsed = parseStorageObject(COMMON_STORAGE_KEY);
  if (!parsed) return {};
  return {
    version: typeof parsed.version === 'number' ? parsed.version : STORAGE_SCHEMA_VERSION,
    ...(parsed.auth !== undefined ? { auth: parsed.auth } : {}),
    ...(parsed.schools !== undefined ? { schools: parsed.schools } : {}),
    ...(parsed.couple !== undefined ? { couple: parsed.couple } : {}),
    ...(parsed.onboarding !== undefined ? { onboarding: parsed.onboarding } : {}),
    ...(parsed.guest !== undefined ? { guest: sanitizeAccountChunk(parsed.guest) } : {}),
  };
}

/** Read the shared cross-account chunk (`xykcb:common`). */
export function readCommonChunk(): CommonChunkRecord {
  return cloneStorageValue(readCommonChunkInternal());
}

/** Persist the shared cross-account chunk (`xykcb:common`), removing it if empty. */
function writeCommonChunk(chunk: CommonChunkRecord): boolean {
  const next: Record<string, unknown> = {
    version: STORAGE_SCHEMA_VERSION,
  };
  if (chunk.auth !== undefined && chunk.auth !== null) next.auth = chunk.auth;
  if (chunk.schools !== undefined && chunk.schools !== null) next.schools = chunk.schools;
  if (chunk.couple !== undefined && chunk.couple !== null) next.couple = chunk.couple;
  if (chunk.onboarding !== undefined && chunk.onboarding !== null) {
    next.onboarding = chunk.onboarding;
  }
  if (chunk.guest) {
    const cleanGuest = sanitizeAccountChunk(chunk.guest);
    if (hasPopulatedDataKeys(cleanGuest as Record<string, unknown>)) {
      next.guest = cleanGuest;
    }
  }

  if (!hasPopulatedDataKeys(next)) {
    safeStorageRemove(COMMON_STORAGE_KEY);
    parsedStorageCache.delete(COMMON_STORAGE_KEY);
    return true;
  }
  const serialized = JSON.stringify(next);
  const ok = safeStorageSet(COMMON_STORAGE_KEY, serialized);
  if (ok) {
    parsedStorageCache.set(COMMON_STORAGE_KEY, { raw: serialized, parsed: next });
  } else {
    parsedStorageCache.delete(COMMON_STORAGE_KEY);
  }
  return ok;
}

export function readCommonSection<T>(section: CommonSectionName, fallback: T): T {
  const chunk = readCommonChunkInternal();
  const value = chunk[section];
  return value === undefined ? fallback : cloneStorageValue(value as T);
}

export function writeCommonSection(section: CommonSectionName, value: unknown): boolean {
  const chunk = readCommonChunkInternal();
  if (value === undefined || value === null) {
    delete chunk[section];
  } else if (section === 'guest') {
    chunk.guest = sanitizeAccountChunk(cloneStorageValue(value));
  } else {
    chunk[section] = cloneStorageValue(value);
  }
  return writeCommonChunk(chunk);
}

export function removeCommonSection(section: CommonSectionName): void {
  const chunk = readCommonChunkInternal();
  if (!(section in chunk)) return;
  delete chunk[section];
  writeCommonChunk(chunk);
}

function readAccountChunkInternal(accountId?: string | null): AccountChunkRecord {
  if (isGuestScope(accountId)) {
    const common = readCommonChunkInternal();
    return sanitizeAccountChunk(common.guest);
  }
  const key = getAccountStorageKey(accountId);
  if (!key) return {};
  return sanitizeAccountChunk(parseStorageObject(key));
}

/** Read a single account's chunk (or guest section inside `xykcb:common`). */
export function readAccountChunk(accountId?: string | null): AccountChunkRecord {
  return cloneStorageValue(readAccountChunkInternal(accountId));
}

function writeAccountChunkInternal(
  accountId: string | null | undefined,
  chunk: AccountChunkRecord
): boolean {
  const clean = sanitizeAccountChunk(chunk);
  if (isGuestScope(accountId)) {
    if (!hasPopulatedDataKeys(clean as Record<string, unknown>)) {
      removeCommonSection('guest');
      return true;
    }
    const common = readCommonChunkInternal();
    common.guest = clean;
    return writeCommonChunk(common);
  }
  const key = getAccountStorageKey(accountId);
  if (!key) return false;
  if (!hasPopulatedDataKeys(clean as Record<string, unknown>)) {
    safeStorageRemove(key);
    parsedStorageCache.delete(key);
    return true;
  }
  const payload: Record<string, unknown> = { version: STORAGE_SCHEMA_VERSION, ...clean };
  const serialized = JSON.stringify(payload);
  const ok = safeStorageSet(key, serialized);
  if (ok) {
    parsedStorageCache.set(key, { raw: serialized, parsed: payload });
  } else {
    parsedStorageCache.delete(key);
  }
  return ok;
}

/** Persist a single account's chunk (or guest section inside `xykcb:common`). */
export function writeAccountChunk(
  accountId: string | null | undefined,
  chunk: AccountChunkRecord
): boolean {
  return writeAccountChunkInternal(accountId, cloneStorageValue(chunk));
}

function stripLegacyWallpaper(accountId: string | null | undefined): void {
  const chunk = readAccountChunkInternal(accountId);
  if ('wallpaper' in chunk) {
    delete chunk.wallpaper;
    writeAccountChunkInternal(accountId, chunk);
  }
}

export function readAccountSection<T>(
  accountId: string | null | undefined,
  section: AccountSectionName,
  fallback: T
): T {
  if (section === 'wallpaper') {
    const wpKey = getWallpaperStorageKey(accountId);
    const dedicated = safeStorageGet(wpKey);
    if (dedicated) {
      return dedicated as T;
    }
    const chunk = readAccountChunkInternal(accountId);
    const legacy =
      typeof chunk.wallpaper === 'string' && chunk.wallpaper.length > 0 ? chunk.wallpaper : '';
    if (legacy) {
      if (safeStorageSet(wpKey, legacy)) {
        stripLegacyWallpaper(accountId);
      }
      return legacy as T;
    }
    return fallback;
  }
  const chunk = readAccountChunkInternal(accountId);
  const value = chunk[section];
  return value === undefined ? fallback : cloneStorageValue(value as T);
}

export function writeAccountSection(
  accountId: string | null | undefined,
  section: AccountSectionName,
  value: unknown
): boolean {
  if (section === 'wallpaper') {
    const wpKey = getWallpaperStorageKey(accountId);
    const nextVal = typeof value === 'string' ? value : '';
    const ok = nextVal.length > 0 ? safeStorageSet(wpKey, nextVal) : (safeStorageRemove(wpKey), true);
    if (ok) {
      stripLegacyWallpaper(accountId);
    }
    return ok;
  }
  const chunk = readAccountChunkInternal(accountId);
  if (value === undefined || value === null) {
    delete chunk[section];
  } else {
    (chunk as Record<string, unknown>)[section] = cloneStorageValue(value);
  }
  return writeAccountChunkInternal(accountId, chunk);
}

export function removeAccountSection(
  accountId: string | null | undefined,
  section: AccountSectionName
): void {
  if (section === 'wallpaper') {
    safeStorageRemove(getWallpaperStorageKey(accountId));
    stripLegacyWallpaper(accountId);
    return;
  }
  const chunk = readAccountChunkInternal(accountId);
  if (!(section in chunk)) return;
  delete chunk[section];
  writeAccountChunkInternal(accountId, chunk);
}

/** Remove an entire account chunk from `localStorage`. */
export function removeAccountChunk(accountId?: string | null): void {
  safeStorageRemove(getWallpaperStorageKey(accountId));
  if (isGuestScope(accountId)) {
    removeCommonSection('guest');
    return;
  }
  const key = getAccountStorageKey(accountId);
  if (key) {
    safeStorageRemove(key);
    parsedStorageCache.delete(key);
  }
}

/** List every account ID that currently has a `xykcb:account:<id>` JSON chunk. */
export function listStoredAccountIds(): string[] {
  const ids: string[] = [];
  for (const key of safeStorageKeys()) {
    if (!key.startsWith(ACCOUNT_STORAGE_PREFIX)) continue;
    const id = key.slice(ACCOUNT_STORAGE_PREFIX.length);
    if (id && !ids.includes(id)) {
      ids.push(id);
    }
  }
  return ids;
}

/** List every scope ID that currently has a `xykcb:wallpaper:<scope>` key. */
export function listStoredWallpaperIds(): string[] {
  const ids: string[] = [];
  for (const key of safeStorageKeys()) {
    if (!key.startsWith(WALLPAPER_STORAGE_PREFIX)) continue;
    const id = key.slice(WALLPAPER_STORAGE_PREFIX.length);
    if (id && !ids.includes(id)) {
      ids.push(id);
    }
  }
  return ids;
}

/** Delete any `xykcb:account:<id>` and `xykcb:wallpaper:<id>` keys whose account ID is not in `activeAccountIds`. */
export function pruneOrphanedAccountChunks(activeAccountIds: ReadonlySet<string>): number {
  const removedIds = new Set<string>();
  for (const id of listStoredAccountIds()) {
    if (id === GUEST_SCOPE) continue;
    if (!activeAccountIds.has(id)) {
      removeAccountChunk(id);
      removedIds.add(id);
    }
  }
  for (const id of listStoredWallpaperIds()) {
    if (id === GUEST_SCOPE) continue;
    if (!activeAccountIds.has(id)) {
      safeStorageRemove(getWallpaperStorageKey(id));
      removedIds.add(id);
    }
  }
  return removedIds.size;
}

/** Measure localStorage bucket sizes (UTF-8 bytes) for `CachePane.vue`. */
export function measureAccountBuckets(activeAccountId?: string | null): AccountStorageBuckets {
  const scope = normalizeAccountScope(activeAccountId);
  const isSignedIn = scope !== GUEST_SCOPE;
  const activeChunk = readAccountChunkInternal(scope);

  const wallpaper = measureUtf8Bytes(readAccountSection<string>(scope, 'wallpaper', ''));
  const schedule = isSignedIn
    ? measureJsonBytes(activeChunk.scheduleCache) + measureJsonBytes(activeChunk.bootSnapshot)
    : 0;
  const customCourses =
    isSignedIn && Array.isArray(activeChunk.customCourses) && activeChunk.customCourses.length > 0
      ? measureJsonBytes(activeChunk.customCourses)
      : 0;
  const dutyHelper = !isEmptyDutySection(activeChunk.dutyHelper)
    ? measureJsonBytes(activeChunk.dutyHelper)
    : 0;
  const system =
    measureJsonBytes(activeChunk.settings) + measureJsonBytes(activeChunk.scheduleView);

  let otherAccounts = 0;
  for (const storedId of listStoredAccountIds()) {
    if (storedId === scope) continue;
    const raw = safeStorageGet(getAccountStorageKey(storedId));
    if (raw) {
      otherAccounts += measureUtf8Bytes(raw);
    }
  }
  for (const wpId of listStoredWallpaperIds()) {
    if (wpId === scope) continue;
    const raw = safeStorageGet(getWallpaperStorageKey(wpId));
    if (raw) {
      otherAccounts += measureUtf8Bytes(raw);
    }
  }

  return {
    wallpaper,
    schedule,
    customCourses,
    dutyHelper,
    system,
    otherAccounts,
  };
}
