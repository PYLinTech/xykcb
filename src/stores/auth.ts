import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { configureApiAuthHooks } from '@/api/client';
import * as endpoints from '@/api/endpoints';
import {
  ApiError,
  type CaptchaChallenge,
  type CaptchaInput,
  type LoginResponse,
  type SchoolCapability,
  type SchoolSummary,
  type UserProfile,
} from '@/api/types';
import { LOCAL_SCHOOL_ID } from '@/domain/localTermPresets';
import { DEFAULT_SCHOOLS, schoolHasCapability } from '@/domain/schoolDefaults';
import { i18n } from '@/i18n';
import {
  clearCachedPublicKey,
  encryptCredential,
  isEncryptedCredential,
} from '@/utils/credentialCrypto';
import { extractCaptchaFromError, formatApiError } from '@/utils/errorMessage';
import { readCommonSection, writeCommonSection } from '@/platform/localDataStore';

const SCHOOLS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export type AccountId = string; // `${school}:${account}`
type AccountKind = 'jw' | 'local';

export function makeAccountId(school: string, account: string): AccountId {
  const s = school.trim();
  const a = account.trim();
  return s && a ? `${s}:${a}` : '';
}

export function isLocalAccount(
  acc: Pick<StoredAccount, 'kind' | 'school'> | null | undefined
): boolean {
  return Boolean(acc && (acc.kind === 'local' || acc.school === LOCAL_SCHOOL_ID));
}

export interface LoginCredentialsInput {
  school: string;
  account: string;
  password: string;
  captcha?: CaptchaInput;
}

export interface StoredAccount {
  id: AccountId;
  kind?: AccountKind;
  school: string;
  account: string;
  sessionToken: string;
  expiresAt: number;
  encryptedCredential: string;
  user: UserProfile | null;
  lastActiveAt: number;
}

interface PersistedAuth {
  activeAccountId: AccountId;
  accounts: StoredAccount[];
}

interface ReauthPromptState {
  open: boolean;
  accountId: AccountId;
  school: string;
  account: string;
  error: string;
  requiresPassword: boolean;
  requiresCaptcha: boolean;
  captcha: CaptchaChallenge | null;
}

function sanitizePersistedAuth(raw: unknown): PersistedAuth {
  if (!raw || typeof raw !== 'object') {
    return { activeAccountId: '', accounts: [] };
  }
  const obj = raw as Partial<PersistedAuth>;
  const deduped = new Map<AccountId, StoredAccount>();

  if (Array.isArray(obj.accounts)) {
    for (const item of obj.accounts) {
      if (!item || typeof item !== 'object') continue;
      const candidate = item as Partial<StoredAccount>;
      const schoolVal = typeof candidate.school === 'string' ? candidate.school.trim() : '';
      const accountVal = typeof candidate.account === 'string' ? candidate.account.trim() : '';
      const id = makeAccountId(schoolVal, accountVal);
      if (!id) continue;

      const rawExp = Number(candidate.expiresAt ?? 0);
      const rawLastActive = Number(candidate.lastActiveAt ?? 0);
      const kind: AccountKind =
        candidate.kind === 'local' || schoolVal === LOCAL_SCHOOL_ID ? 'local' : 'jw';
      deduped.set(id, {
        id,
        kind,
        school: schoolVal,
        account: accountVal,
        sessionToken:
          kind === 'local'
            ? ''
            : typeof candidate.sessionToken === 'string'
              ? candidate.sessionToken
              : '',
        expiresAt: kind === 'local' ? 0 : Number.isFinite(rawExp) ? rawExp : 0,
        encryptedCredential:
          kind === 'jw' && isEncryptedCredential(candidate.encryptedCredential)
            ? candidate.encryptedCredential
            : '',
        user:
          candidate.user && typeof candidate.user === 'object' && !Array.isArray(candidate.user)
            ? candidate.user
            : null,
        lastActiveAt: Number.isFinite(rawLastActive) ? rawLastActive : 0,
      });
    }
  }

  const accounts = Array.from(deduped.values());
  const rawActive = typeof obj.activeAccountId === 'string' ? obj.activeAccountId : '';
  const activeAccountId = deduped.has(rawActive) ? rawActive : '';

  return {
    activeAccountId,
    accounts,
  };
}

function sanitizeSchools(raw: unknown): SchoolSummary[] {
  if (!Array.isArray(raw)) return [];
  const defaultsById = new Map(DEFAULT_SCHOOLS.map((s) => [s.id, s]));
  return raw
    .filter(
      (item): item is SchoolSummary =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as Partial<SchoolSummary>).id === 'string' &&
            (item as Partial<SchoolSummary>).id!.trim() !== '' &&
            (item as Partial<SchoolSummary>).name &&
            typeof (item as Partial<SchoolSummary>).name === 'object'
        )
    )
    .map((item) => {
      const id = item.id.trim();
      const def = defaultsById.get(id);
      return {
        ...item,
        id,
        name: {
          ...(def?.name || {}),
          ...item.name,
        },
      };
    });
}

interface PersistedSchoolsCache {
  cachedAt: number;
  schools: SchoolSummary[];
}

function readCachedSchools(): PersistedSchoolsCache {
  const raw = readCommonSection<unknown>('schools', null);
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Partial<PersistedSchoolsCache>;
    const rawCachedAt = Number(obj.cachedAt ?? 0);
    return {
      cachedAt: Number.isFinite(rawCachedAt) ? rawCachedAt : 0,
      schools: sanitizeSchools(obj.schools),
    };
  }
  return { cachedAt: 0, schools: [] };
}

export const useAuthStore = defineStore('auth', () => {
  const initial = sanitizePersistedAuth(readCommonSection<unknown>('auth', null));
  const initialSchools = readCachedSchools();
  let schoolsCachedAt = initialSchools.cachedAt;

  const accounts = ref<StoredAccount[]>(initial.accounts);
  const activeAccountId = ref<AccountId>(initial.activeAccountId);

  const schools = ref<SchoolSummary[]>(
    initialSchools.schools.length > 0 ? initialSchools.schools : DEFAULT_SCHOOLS
  );
  const schoolsLoading = ref<boolean>(false);
  let schoolsInFlight: Promise<SchoolSummary[]> | null = null;
  let reauthRunId = 0;

  const reauthPrompt = ref<ReauthPromptState>({
    open: false,
    accountId: '',
    school: '',
    account: '',
    error: '',
    requiresPassword: false,
    requiresCaptcha: false,
    captcha: null,
  });

  let reauthWaiters: Array<{
    accountId: AccountId;
    resolve: (token: string) => void;
    reject: (err: unknown) => void;
  }> = [];

  const activeAccount = computed<StoredAccount | null>(() => {
    if (!activeAccountId.value) return null;
    return accounts.value.find((a) => a.id === activeAccountId.value) || null;
  });

  const sortedAccounts = computed<StoredAccount[]>(() => {
    const curId = activeAccountId.value;
    return [...accounts.value].sort((a, b) => {
      if (a.id === curId && b.id !== curId) return -1;
      if (b.id === curId && a.id !== curId) return 1;
      return (b.lastActiveAt || 0) - (a.lastActiveAt || 0);
    });
  });

  const sessionToken = computed<string>(() => activeAccount.value?.sessionToken || '');
  const school = computed<string>(
    () => activeAccount.value?.school || schools.value[0]?.id || DEFAULT_SCHOOLS[0].id
  );
  const account = computed<string>(() => activeAccount.value?.account || '');
  const user = computed<UserProfile | null>(() => activeAccount.value?.user || null);

  const isLocalActive = computed<boolean>(() => isLocalAccount(activeAccount.value));

  const isLoggedIn = computed<boolean>(() =>
    Boolean(
      activeAccount.value &&
        activeAccount.value.school &&
        activeAccount.value.account &&
        (isLocalAccount(activeAccount.value) || activeAccount.value.sessionToken)
    )
  );

  const currentSchool = computed<SchoolSummary | undefined>(() =>
    isLocalActive.value ? undefined : schools.value.find((s) => s.id === school.value)
  );

  function hasCapability(cap: SchoolCapability): boolean {
    if (isLocalActive.value) return false;
    return schoolHasCapability(currentSchool.value, cap);
  }

  function persist(): void {
    const payload: PersistedAuth = {
      activeAccountId: activeAccountId.value,
      accounts: accounts.value.map((item) => ({
        ...item,
        encryptedCredential: isEncryptedCredential(item.encryptedCredential)
          ? item.encryptedCredential
          : '',
      })),
    };
    writeCommonSection('auth', payload);
  }

  function upsertAccountRecord(nextItem: StoredAccount): void {
    const idx = accounts.value.findIndex((item) => item.id === nextItem.id);
    if (idx >= 0) {
      const nextList = [...accounts.value];
      nextList[idx] = nextItem;
      accounts.value = nextList;
    } else {
      accounts.value = [...accounts.value, nextItem];
    }
  }

  function applyLoginResult(res: LoginResponse, encryptedCredential?: string): void {
    const id = makeAccountId(res.school, res.account);
    if (!id) return;
    const existing = accounts.value.find((item) => item.id === id) || null;
    const nextEncrypted = isEncryptedCredential(encryptedCredential)
      ? encryptedCredential
      : existing?.encryptedCredential || '';

    const updated: StoredAccount = {
      id,
      kind: 'jw',
      school: res.school,
      account: res.account,
      sessionToken: res.sessionToken,
      expiresAt: res.expiresAt,
      encryptedCredential: nextEncrypted,
      user: res.user || existing?.user || null,
      lastActiveAt: Date.now(),
    };

    upsertAccountRecord(updated);
    activeAccountId.value = id;
    persist();
    if (
      reauthPrompt.value.open &&
      reauthPrompt.value.accountId &&
      reauthPrompt.value.accountId !== id
    ) {
      rejectPendingReauth(new ApiError(401, 'SESSION_EXPIRED', 'Account switched'));
    }
  }

  function createLocalAccount(input: { name: string; note?: string }): StoredAccount {
    const trimmedName =
      input.name.trim() || i18n.global.t('mine.accounts.localAccountLabel');
    const trimmedNote = (input.note || '').trim();
    const existingIds = new Set(accounts.value.map((item) => item.id));
    let accountUid = `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    let id = makeAccountId(LOCAL_SCHOOL_ID, accountUid);
    while (!id || existingIds.has(id)) {
      accountUid = `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      id = makeAccountId(LOCAL_SCHOOL_ID, accountUid);
    }

    const created: StoredAccount = {
      id,
      kind: 'local',
      school: LOCAL_SCHOOL_ID,
      account: accountUid,
      sessionToken: '',
      expiresAt: 0,
      encryptedCredential: '',
      user: {
        school: LOCAL_SCHOOL_ID,
        studentId: '',
        name: trimmedName,
        ...(trimmedNote ? { academy: trimmedNote } : {}),
      },
      lastActiveAt: Date.now(),
    };

    upsertAccountRecord(created);
    activeAccountId.value = id;
    persist();
    if (reauthPrompt.value.open) {
      rejectPendingReauth(new ApiError(401, 'SESSION_EXPIRED', 'Account switched'));
    }
    return created;
  }

  function updateLocalAccountProfile(
    accountId: AccountId,
    patch: { name?: string; note?: string }
  ): boolean {
    const target = accounts.value.find((item) => item.id === accountId);
    if (!target || !isLocalAccount(target)) return false;
    const nextName =
      typeof patch.name === 'string' ? patch.name.trim() || target.user?.name || '' : target.user?.name || '';
    const nextNote =
      typeof patch.note === 'string' ? patch.note.trim() : target.user?.academy || '';
    upsertAccountRecord({
      ...target,
      kind: 'local',
      user: {
        school: LOCAL_SCHOOL_ID,
        studentId: '',
        name: nextName,
        ...(nextNote ? { academy: nextNote } : {}),
      },
    });
    persist();
    return true;
  }

  let schoolsReqSeq = 0;

  async function fetchSchools(force = false): Promise<SchoolSummary[]> {
    if (
      !force &&
      schoolsCachedAt > 0 &&
      Date.now() - schoolsCachedAt < SCHOOLS_CACHE_TTL_MS &&
      schools.value.length > 0
    ) {
      return schools.value;
    }
    if (!force && schoolsInFlight) {
      return schoolsInFlight;
    }
    const seq = ++schoolsReqSeq;
    schoolsLoading.value = true;
    let req: Promise<SchoolSummary[]> | null = null;
    req = (async (): Promise<SchoolSummary[]> => {
      try {
        const res = await endpoints.getSchools();
        const sanitized = sanitizeSchools(res.schools);
        if (seq === schoolsReqSeq && sanitized.length > 0) {
          schools.value = sanitized;
          schoolsCachedAt = Date.now();
          writeCommonSection('schools', {
            cachedAt: schoolsCachedAt,
            schools: sanitized,
          });
        }
        return schools.value;
      } catch {
        return schools.value;
      } finally {
        if (schoolsInFlight === req) {
          schoolsInFlight = null;
          schoolsLoading.value = false;
        }
      }
    })();
    schoolsInFlight = req;
    return req;
  }

  async function loginWithPassword(
    input: LoginCredentialsInput
  ): Promise<{ res: LoginResponse; encryptedCredential: string }> {
    const encrypted = await encryptCredential({
      school: input.school,
      account: input.account,
      password: input.password,
    });
    try {
      const res = await endpoints.login({
        encryptedCredential: encrypted,
        captcha: input.captcha,
      });
      return { res, encryptedCredential: encrypted };
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CREDENTIAL_KEY_EXPIRED') {
        clearCachedPublicKey();
        const freshEncrypted = await encryptCredential(
          {
            school: input.school,
            account: input.account,
            password: input.password,
          },
          { forceRefreshKey: true }
        );
        const res = await endpoints.login({
          encryptedCredential: freshEncrypted,
          captcha: input.captcha,
        });
        return { res, encryptedCredential: freshEncrypted };
      }
      throw err;
    }
  }

  async function performLogin(input: LoginCredentialsInput): Promise<LoginResponse> {
    const { res, encryptedCredential } = await loginWithPassword(input);
    applyLoginResult(res, encryptedCredential);
    const loggedInId = makeAccountId(res.school, res.account);
    if (reauthPrompt.value.open && loggedInId && reauthPrompt.value.accountId === loggedInId) {
      resolvePendingReauth(loggedInId, res.sessionToken);
    }
    const schoolMeta = schools.value.find((s) => s.id === res.school);
    if (!res.user && loggedInId && schoolHasCapability(schoolMeta, 'profile')) {
      try {
        if (activeAccountId.value === loggedInId) {
          const profile = await endpoints.getMe();
          const current = accounts.value.find((item) => item.id === loggedInId);
          if (current) {
            upsertAccountRecord({
              ...current,
              user: profile,
            });
            persist();
          }
        }
      } catch {
        // Profile fetch is best-effort after login
      }
    }
    return res;
  }

  async function fetchMe(): Promise<UserProfile | null> {
    const targetId = activeAccountId.value;
    if (!targetId || !isLoggedIn.value || !hasCapability('profile')) return user.value;
    const profile = await endpoints.getMe();
    const target = accounts.value.find((item) => item.id === targetId);
    if (target) {
      upsertAccountRecord({
        ...target,
        user: profile,
      });
      persist();
    }
    return targetId === activeAccountId.value ? profile : user.value;
  }

  function resolvePendingReauth(accountId: AccountId, token: string): void {
    const waiters = reauthWaiters;
    reauthWaiters = [];
    reauthPrompt.value = {
      open: false,
      accountId: '',
      school: '',
      account: '',
      error: '',
      requiresPassword: false,
      requiresCaptcha: false,
      captcha: null,
    };
    waiters.forEach((w) => {
      if (w.accountId === accountId) {
        w.resolve(token);
      } else {
        w.reject(new ApiError(401, 'SESSION_EXPIRED', 'Account switched'));
      }
    });
  }

  function rejectPendingReauth(err: unknown): void {
    reauthRunId += 1;
    const waiters = reauthWaiters;
    reauthWaiters = [];
    reauthPrompt.value = {
      open: false,
      accountId: '',
      school: '',
      account: '',
      error: '',
      requiresPassword: false,
      requiresCaptcha: false,
      captcha: null,
    };
    waiters.forEach((w) => w.reject(err));
  }

  function switchAccount(targetId: AccountId): boolean {
    const target = accounts.value.find((item) => item.id === targetId);
    if (!target) return false;
    if (activeAccountId.value === targetId) return true;

    activeAccountId.value = targetId;
    upsertAccountRecord({
      ...target,
      lastActiveAt: Date.now(),
    });
    persist();
    rejectPendingReauth(new ApiError(401, 'SESSION_EXPIRED', 'Account switched'));
    return true;
  }

  function removeAccount(targetId: AccountId): {
    removedActive: boolean;
    nextActiveAccount: StoredAccount | null;
  } {
    const existed = accounts.value.some((item) => item.id === targetId);
    if (!existed) {
      return {
        removedActive: false,
        nextActiveAccount: activeAccount.value,
      };
    }

    const removedActive = targetId === activeAccountId.value;
    const remaining = accounts.value.filter((item) => item.id !== targetId);
    accounts.value = remaining;

    let nextActive: StoredAccount | null = activeAccount.value;
    if (removedActive) {
      const candidates = [...remaining]
        .filter((item) => isLocalAccount(item) || Boolean(item.sessionToken))
        .sort((a, b) => (b.lastActiveAt || 0) - (a.lastActiveAt || 0));
      nextActive = candidates[0] || null;
      activeAccountId.value = nextActive?.id || '';
      rejectPendingReauth(new ApiError(401, 'UNAUTHORIZED', 'Signed out'));
    }

    persist();
    return {
      removedActive,
      nextActiveAccount: nextActive,
    };
  }

  function clearSessionToken(): void {
    const cur = activeAccount.value;
    if (!cur) return;
    upsertAccountRecord({
      ...cur,
      sessionToken: '',
      expiresAt: 0,
    });
    persist();
  }

  function updateAccountSession(
    accountId: AccountId,
    nextToken: string,
    nextExpiresAt: number
  ): void {
    const target = accounts.value.find((item) => item.id === accountId);
    if (!target || !nextToken) return;
    upsertAccountRecord({
      ...target,
      sessionToken: nextToken,
      expiresAt: nextExpiresAt > 0 ? nextExpiresAt : target.expiresAt,
    });
    persist();
  }

  function applyMigratedAccountUpgrade(
    accountId: AccountId,
    patch: {
      encryptedCredential?: string;
      sessionToken?: string;
      expiresAt?: number;
      user?: UserProfile | null;
      expectedPlaceholderToken?: string;
    }
  ): void {
    const target = accounts.value.find((item) => item.id === accountId);
    if (!target) return;

    let changed = false;
    const nextRecord: StoredAccount = { ...target };

    if (
      patch.encryptedCredential &&
      isEncryptedCredential(patch.encryptedCredential) &&
      !isEncryptedCredential(target.encryptedCredential)
    ) {
      nextRecord.encryptedCredential = patch.encryptedCredential;
      changed = true;
    }

    const nextToken = patch.sessionToken?.trim() || '';
    const placeholder = patch.expectedPlaceholderToken;
    const canUpgradeSession =
      Boolean(nextToken) && (!target.sessionToken || target.sessionToken === placeholder);
    if (canUpgradeSession) {
      nextRecord.sessionToken = nextToken;
      if (typeof patch.expiresAt === 'number' && patch.expiresAt > 0) {
        nextRecord.expiresAt = patch.expiresAt;
      }
      if (patch.user) {
        nextRecord.user = patch.user;
      }
      changed = true;
    }

    if (!changed) return;

    upsertAccountRecord(nextRecord);
    persist();

    if (
      canUpgradeSession &&
      reauthPrompt.value.open &&
      reauthPrompt.value.accountId === accountId
    ) {
      resolvePendingReauth(accountId, nextToken);
    }
  }

  async function openInteractiveReauth(
    targetId: AccountId,
    initialCaptcha: CaptchaChallenge | null = null,
    errorMsg = '',
    requiresPassword = true
  ): Promise<string> {
    const target = accounts.value.find((item) => item.id === targetId);
    if (!target || activeAccountId.value !== targetId) {
      throw new ApiError(401, 'SESSION_EXPIRED', 'Account switched');
    }

    const runId = ++reauthRunId;
    const targetSchool = schools.value.find((s) => s.id === target.school);
    let captcha = initialCaptcha;
    if (!captcha && targetSchool?.requiresCaptcha) {
      try {
        captcha = await endpoints.getCaptcha(target.school);
      } catch {
        captcha = null;
      }
    }

    if (runId !== reauthRunId || activeAccountId.value !== targetId) {
      throw new ApiError(401, 'SESSION_EXPIRED', 'Account switched');
    }

    reauthPrompt.value = {
      open: true,
      accountId: targetId,
      school: target.school,
      account: target.account,
      error: errorMsg,
      requiresPassword,
      requiresCaptcha: Boolean(targetSchool?.requiresCaptcha || captcha),
      captcha,
    };

    return new Promise<string>((resolve, reject) => {
      reauthWaiters.push({ accountId: targetId, resolve, reject });
    });
  }

  async function submitInteractiveReauth(input: {
    password?: string;
    captcha?: CaptchaInput;
  }): Promise<boolean> {
    const targetId = reauthPrompt.value.accountId || activeAccountId.value;
    const target = accounts.value.find((item) => item.id === targetId);
    if (!target || activeAccountId.value !== targetId) {
      throw new ApiError(401, 'SESSION_EXPIRED', 'Account switched');
    }

    const runId = reauthRunId;
    try {
      let res: LoginResponse;
      let nextEncrypted = target.encryptedCredential;

      if (input.password) {
        const out = await loginWithPassword({
          school: target.school,
          account: target.account,
          password: input.password,
          captcha: input.captcha,
        });
        res = out.res;
        nextEncrypted = out.encryptedCredential;
      } else if (isEncryptedCredential(target.encryptedCredential)) {
        res = await endpoints.login({
          encryptedCredential: target.encryptedCredential,
          captcha: input.captcha,
        });
      } else {
        throw new ApiError(400, 'BAD_REQUEST', 'Password is required');
      }

      const stillPresent = accounts.value.some((item) => item.id === targetId);
      if (runId !== reauthRunId || activeAccountId.value !== targetId || !stillPresent) {
        return false;
      }
      applyLoginResult(res, nextEncrypted);
      resolvePendingReauth(targetId, res.sessionToken);
      const schoolMeta = schools.value.find((s) => s.id === res.school);
      if (!res.user && schoolHasCapability(schoolMeta, 'profile')) {
        void fetchMe().catch(() => undefined);
      }
      return true;
    } catch (err) {
      const stillPresent = accounts.value.some((item) => item.id === targetId);
      if (runId !== reauthRunId || activeAccountId.value !== targetId || !stillPresent) {
        return false;
      }
      if (err instanceof ApiError && reauthPrompt.value.open) {
        if (err.code === 'CREDENTIAL_KEY_EXPIRED' || err.code === 'INVALID_CREDENTIALS') {
          if (err.code === 'CREDENTIAL_KEY_EXPIRED') {
            clearCachedPublicKey();
          }
          const latest = accounts.value.find((item) => item.id === targetId);
          if (latest) {
            upsertAccountRecord({
              ...latest,
              encryptedCredential: '',
            });
            persist();
          }
          reauthPrompt.value = {
            ...reauthPrompt.value,
            requiresPassword: true,
          };
        }
        const nextCaptcha = extractCaptchaFromError(err);
        const localizedErr = formatApiError(err);
        if (nextCaptcha) {
          reauthPrompt.value = {
            ...reauthPrompt.value,
            captcha: nextCaptcha,
            error: localizedErr,
          };
        } else {
          reauthPrompt.value = {
            ...reauthPrompt.value,
            error: localizedErr,
          };
        }
      }
      throw err;
    }
  }

  function cancelInteractiveReauth(): void {
    clearSessionToken();
    rejectPendingReauth(new ApiError(401, 'SESSION_EXPIRED', 'Re-authentication canceled'));
  }

  async function refreshSessionForApi(triggerError?: ApiError): Promise<string> {
    const targetId = activeAccountId.value;
    const target = accounts.value.find((item) => item.id === targetId);
    if (!target) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Authentication required');
    }

    if (
      triggerError &&
      (triggerError.code === 'CREDENTIAL_KEY_EXPIRED' ||
        triggerError.code === 'INVALID_CREDENTIALS')
    ) {
      if (triggerError.code === 'CREDENTIAL_KEY_EXPIRED') {
        clearCachedPublicKey();
      }
      upsertAccountRecord({
        ...target,
        encryptedCredential: '',
      });
      persist();
      return openInteractiveReauth(targetId, null, formatApiError(triggerError), true);
    }

    const hasEncrypted = isEncryptedCredential(target.encryptedCredential);
    const targetSchool = schools.value.find((s) => s.id === target.school);
    if (
      triggerError &&
      (triggerError.code === 'CAPTCHA_REQUIRED' || triggerError.code === 'INVALID_CAPTCHA')
    ) {
      const challenge = extractCaptchaFromError(triggerError);
      return openInteractiveReauth(
        targetId,
        challenge,
        triggerError.code === 'INVALID_CAPTCHA' ? formatApiError(triggerError) : '',
        !hasEncrypted
      );
    }

    const needsPassword = !hasEncrypted || !targetSchool?.requiresCaptcha;
    return openInteractiveReauth(targetId, null, '', needsPassword);
  }

  function initApiHooks(): void {
    configureApiAuthHooks({
      getToken: () => sessionToken.value || null,
      getCredential: () =>
        isEncryptedCredential(activeAccount.value?.encryptedCredential)
          ? activeAccount.value!.encryptedCredential
          : null,
      getAccountKey: () => activeAccountId.value,
      onSessionRefreshed: (nextToken, nextExp, accountKey) => {
        if (accountKey) {
          updateAccountSession(accountKey, nextToken, nextExp);
        }
      },
      refreshSession: refreshSessionForApi,
    });
  }

  initApiHooks();

  return {
    accounts,
    activeAccountId,
    sortedAccounts,
    school,
    account,
    user,
    schools,
    schoolsLoading,
    reauthPrompt,
    isLoggedIn,
    isLocalActive,
    currentSchool,
    hasCapability,
    fetchSchools,
    performLogin,
    createLocalAccount,
    updateLocalAccountProfile,
    fetchMe,
    switchAccount,
    removeAccount,
    updateAccountSession,
    applyMigratedAccountUpgrade,
    submitInteractiveReauth,
    cancelInteractiveReauth,
  };
});
