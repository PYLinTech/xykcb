import type { TermConfig } from '@/api/types';
import { safeStorageGet, safeStorageKeys, safeStorageRemove, safeStorageSet } from '@/utils/safeStorage';

export const COMMON_STORAGE_KEY = 'xykcb:common';
const ACCOUNT_STORAGE_PREFIX = 'xykcb:account:';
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

/** Read the shared cross-account chunk (`xykcb:common`). */
export function readCommonChunk(): CommonChunkRecord {
  const parsed = parsePlainObject(safeStorageGet(COMMON_STORAGE_KEY));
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
    return true;
  }
  return safeStorageSet(COMMON_STORAGE_KEY, JSON.stringify(next));
}

export function readCommonSection<T>(section: CommonSectionName, fallback: T): T {
  const chunk = readCommonChunk();
  const value = chunk[section];
  return value === undefined ? fallback : (value as T);
}

export function writeCommonSection(section: CommonSectionName, value: unknown): boolean {
  const chunk = readCommonChunk();
  if (value === undefined || value === null) {
    delete chunk[section];
  } else if (section === 'guest') {
    chunk.guest = sanitizeAccountChunk(value);
  } else {
    chunk[section] = value;
  }
  return writeCommonChunk(chunk);
}

export function removeCommonSection(section: CommonSectionName): void {
  const chunk = readCommonChunk();
  if (!(section in chunk)) return;
  delete chunk[section];
  writeCommonChunk(chunk);
}

/** Read a single account's chunk (or guest section inside `xykcb:common`). */
export function readAccountChunk(accountId?: string | null): AccountChunkRecord {
  if (isGuestScope(accountId)) {
    const common = readCommonChunk();
    return sanitizeAccountChunk(common.guest);
  }
  const key = getAccountStorageKey(accountId);
  if (!key) return {};
  return sanitizeAccountChunk(parsePlainObject(safeStorageGet(key)));
}

/** Persist a single account's chunk (or guest section inside `xykcb:common`). */
export function writeAccountChunk(
  accountId: string | null | undefined,
  chunk: AccountChunkRecord
): boolean {
  const clean = sanitizeAccountChunk(chunk);
  if (isGuestScope(accountId)) {
    if (!hasPopulatedDataKeys(clean as Record<string, unknown>)) {
      removeCommonSection('guest');
      return true;
    }
    return writeCommonSection('guest', clean);
  }
  const key = getAccountStorageKey(accountId);
  if (!key) return false;
  if (!hasPopulatedDataKeys(clean as Record<string, unknown>)) {
    safeStorageRemove(key);
    return true;
  }
  return safeStorageSet(key, JSON.stringify({ version: STORAGE_SCHEMA_VERSION, ...clean }));
}

export function readAccountSection<T>(
  accountId: string | null | undefined,
  section: AccountSectionName,
  fallback: T
): T {
  const chunk = readAccountChunk(accountId);
  const value = chunk[section];
  return value === undefined ? fallback : (value as T);
}

export function writeAccountSection(
  accountId: string | null | undefined,
  section: AccountSectionName,
  value: unknown
): boolean {
  const chunk = readAccountChunk(accountId);
  if (value === undefined || value === null) {
    delete chunk[section];
  } else {
    (chunk as Record<string, unknown>)[section] = value;
  }
  return writeAccountChunk(accountId, chunk);
}

export function removeAccountSection(
  accountId: string | null | undefined,
  section: AccountSectionName
): void {
  const chunk = readAccountChunk(accountId);
  if (!(section in chunk)) return;
  delete chunk[section];
  writeAccountChunk(accountId, chunk);
}

/** Remove an entire account chunk from `localStorage`. */
export function removeAccountChunk(accountId?: string | null): void {
  if (isGuestScope(accountId)) {
    removeCommonSection('guest');
    return;
  }
  const key = getAccountStorageKey(accountId);
  if (key) safeStorageRemove(key);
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

/** Delete any `xykcb:account:<id>` chunks whose account ID is not in `activeAccountIds`. */
export function pruneOrphanedAccountChunks(activeAccountIds: ReadonlySet<string>): number {
  let removed = 0;
  for (const id of listStoredAccountIds()) {
    if (id === GUEST_SCOPE) continue;
    if (!activeAccountIds.has(id)) {
      removeAccountChunk(id);
      removed += 1;
    }
  }
  return removed;
}

/** Measure localStorage bucket sizes (UTF-8 bytes) for `CachePane.vue`. */
export function measureAccountBuckets(activeAccountId?: string | null): AccountStorageBuckets {
  const scope = normalizeAccountScope(activeAccountId);
  const isSignedIn = scope !== GUEST_SCOPE;
  const activeChunk = readAccountChunk(scope);

  const wallpaper = measureUtf8Bytes(activeChunk.wallpaper || '');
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

  return {
    wallpaper,
    schedule,
    customCourses,
    dutyHelper,
    system,
    otherAccounts,
  };
}
