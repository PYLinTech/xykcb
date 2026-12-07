import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiAuthHooks } from '@/api/client';
import * as endpoints from '@/api/endpoints';
import { ApiError, type LoginResponse, type ScheduleResponse } from '@/api/types';
import { formatApiError } from '@/utils/errorMessage';
import { useToast } from '@/composables/useToast';
import {
  createDefaultLocalTerm,
  getPresetTimeSlots,
} from '@/domain/localTermPresets';
import {
  COMMON_STORAGE_KEY,
  getAccountStorageKey,
  getWallpaperStorageKey,
  GUEST_SCOPE,
  measureAccountBuckets,
  readAccountSection,
  readCommonSection,
  writeAccountSection,
} from '@/platform/localDataStore';
import {
  activateCurrentAccount,
  createLocalAccountSession,
  purgeOrphanedAccountData,
  signOutAccount,
  switchActiveAccount,
} from '@/stores/accountSession';
import { isLocalAccount, makeAccountId, useAuthStore } from '@/stores/auth';
import { useCoupleSpaceStore } from '@/stores/coupleSpace';
import { useCustomCoursesStore } from '@/stores/customCourses';
import {
  isScheduleCacheStale,
  SCHEDULE_CACHE_MAX_AGE_MS,
  useScheduleStore,
} from '@/stores/schedule';
import {
  useSettingsStore,
} from '@/stores/settings';
import { DEFAULT_BRAND_COLOR } from '@/styles/themes';
import { clearCachedPublicKey, isEncryptedCredential } from '@/utils/credentialCrypto';
import { getOtherAccountsWallpaperBytes } from '@/utils/wallpaperStore';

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

function makeSampleSchedule(courseName: string): ScheduleResponse {
  return {
    currentTermId: '2025-2026-2',
    activeTermId: '2025-2026-2',
    availableTerms: [{ termId: '2025-2026-2', name: '2025-2026-2' }],
    terms: [
      {
        termId: '2025-2026-2',
        name: '2025-2026-2',
        startDate: '2026-03-02',
        totalWeeks: 20,
        timeSlots: [{ section: 1, start: '08:00', end: '08:45', periodGroup: 1 }],
        mergeableSections: [],
      },
    ],
    courses: [
      {
        id: `c_${courseName}`,
        termId: '2025-2026-2',
        name: courseName,
        location: 'A101',
        teacher: '张老师',
        weeks: [1, 2],
        weekday: 1,
        sections: [1],
      },
    ],
    unscheduledCourses: [],
  };
}

describe('multi-account isolation & concurrency safety', () => {
  let testPublicKeyPem = '';

  beforeAll(async () => {
    ensureLocalStorageMock();
    const pair = await globalThis.crypto.subtle.generateKey(
      {
        name: 'RSA-OAEP',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['encrypt', 'decrypt']
    );
    const spki = new Uint8Array(await globalThis.crypto.subtle.exportKey('spki', pair.publicKey));
    let binary = '';
    for (let i = 0; i < spki.length; i++) binary += String.fromCharCode(spki[i]);
    const b64 = btoa(binary).replace(/(.{64})/g, '$1\n');
    testPublicKeyPem = `-----BEGIN PUBLIC KEY-----\n${b64}\n-----END PUBLIC KEY-----`;
  });

  beforeEach(() => {
    ensureLocalStorageMock();
    window.localStorage.clear();
    clearCachedPublicKey();
    setActivePinia(createPinia());
    vi.spyOn(endpoints, 'getAuthPublicKey').mockResolvedValue({
      keyId: 'testkey01',
      algorithm: 'RSA-OAEP-256',
      publicKey: testPublicKeyPem,
    });
  });

  afterEach(() => {
    clearCachedPublicKey();
    vi.restoreAllMocks();
  });

  it('upserts, switches, persists encrypted credentials without plaintext, and removes accounts cleanly', async () => {
    const loginSpy = vi
      .spyOn(endpoints, 'login')
      .mockResolvedValueOnce({
        sessionToken: 'tok_hnit_1001',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1001',
        user: { school: 'hnit', studentId: '1001', name: '同学_1001' },
      })
      .mockResolvedValueOnce({
        sessionToken: 'tok_usc_2002',
        expiresAt: 1999999999,
        school: 'usc',
        account: '2002',
        user: { school: 'usc', studentId: '2002', name: '同学_2002' },
      })
      .mockResolvedValueOnce({
        sessionToken: 'tok_hnit_1001_v2',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1001',
        user: { school: 'hnit', studentId: '1001', name: '同学_1001' },
      });

    const authStore = useAuthStore();
    await authStore.performLogin({ school: 'hnit', account: '1001', password: 'p1_secret' });
    await authStore.performLogin({ school: 'usc', account: '2002', password: 'p2_secret' });

    expect(loginSpy).toHaveBeenCalledTimes(2);
    expect(isEncryptedCredential(loginSpy.mock.calls[0][0].encryptedCredential)).toBe(true);
    expect(authStore.accounts).toHaveLength(2);
    expect(authStore.activeAccountId).toBe('usc:2002');
    expect(authStore.account).toBe('2002');

    // Re-login same account updates token and encryptedCredential without creating duplicate
    await authStore.performLogin({ school: 'hnit', account: '1001', password: 'p1_new_secret' });
    expect(authStore.accounts).toHaveLength(2);
    expect(authStore.activeAccountId).toBe('hnit:1001');
    const updatedAcc = authStore.accounts.find((a) => a.id === 'hnit:1001');
    expect(isEncryptedCredential(updatedAcc?.encryptedCredential)).toBe(true);

    const persistedRaw = window.localStorage.getItem(COMMON_STORAGE_KEY);
    expect(persistedRaw).not.toBeNull();
    expect(persistedRaw).not.toContain('p1_secret');
    expect(persistedRaw).not.toContain('p1_new_secret');
    expect(persistedRaw).not.toContain('p2_secret');
    expect(persistedRaw).not.toContain('savedPassword');
    expect(persistedRaw).not.toContain('rememberPassword');
    const parsed = readCommonSection<{ activeAccountId: string; accounts: unknown[] } | null>(
      'auth',
      null
    );
    expect(parsed?.activeAccountId).toBe('hnit:1001');
    expect(parsed?.accounts).toHaveLength(2);

    // Switch back to second account
    expect(authStore.switchAccount('usc:2002')).toBe(true);
    expect(authStore.activeAccountId).toBe('usc:2002');

    // Remove non-active account preserves active account
    const rmInactive = authStore.removeAccount('hnit:1001');
    expect(rmInactive.removedActive).toBe(false);
    expect(authStore.activeAccountId).toBe('usc:2002');
    expect(authStore.accounts).toHaveLength(1);

    // Remove active account signs out completely
    const rmActive = authStore.removeAccount('usc:2002');
    expect(rmActive.removedActive).toBe(true);
    expect(rmActive.nextActiveAccount).toBeNull();
    expect(authStore.isLoggedIn).toBe(false);
  });

  it('isolates appearance settings, wallpaper, custom courses, and schedule views per account', async () => {
    vi.spyOn(endpoints, 'getSchools').mockResolvedValue({ schools: [] });
    vi.spyOn(endpoints, 'login')
      .mockResolvedValueOnce({
        sessionToken: 'tok_1001',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1001',
        user: { school: 'hnit', studentId: '1001', name: '1001' },
      })
      .mockResolvedValueOnce({
        sessionToken: 'tok_1002',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1002',
        user: { school: 'hnit', studentId: '1002', name: '1002' },
      });
    vi.spyOn(endpoints, 'getSchedule').mockResolvedValue(makeSampleSchedule('默认课'));

    const authStore = useAuthStore();
    const settingsStore = useSettingsStore();
    const scheduleStore = useScheduleStore();
    const customStore = useCustomCoursesStore();

    // Account A (hnit:1001)
    await authStore.performLogin({ school: 'hnit', account: '1001', password: 'p1' });
    settingsStore.loadForAccount(authStore.activeAccountId);
    settingsStore.setTheme('dark');
    settingsStore.setColor('iceBlue');
    settingsStore.setLanguage('en');
    settingsStore.setShowWeekend(false);
    scheduleStore.setView('dayView');
    const svgA = new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], 'a.svg', {
      type: 'image/svg+xml',
    });
    await settingsStore.setWallpaperFile(svgA);
    customStore.upsert(authStore.activeAccountId, {
      type: 'add',
      targetHash: '',
      termId: '2025-2026-2',
      name: 'A的自定义课',
      location: 'A201',
      teacher: '',
      weeks: [1],
      weekday: 2,
      sections: [3, 4],
    });

    // Account B at SAME school (hnit:1002)
    await authStore.performLogin({ school: 'hnit', account: '1002', password: 'p2' });
    settingsStore.loadForAccount(authStore.activeAccountId);
    scheduleStore.loadForAccount();

    expect(settingsStore.theme).toBe('system');
    expect(settingsStore.color).toBe(DEFAULT_BRAND_COLOR);
    expect(settingsStore.language).toBe('zh-cn');
    expect(settingsStore.showWeekend).toBe(true);
    expect(settingsStore.hasWallpaper).toBe(false);
    expect(scheduleStore.viewType).toBe('weekView');
    expect(customStore.getForTerm('hnit:1002', '2025-2026-2')).toHaveLength(0);

    // Other-account byte helpers exclude active B while counting A's wallpaper & custom courses
    expect(customStore.getOtherAccountsBytes('hnit:1002')).toBe(
      customStore.getAccountBytes('hnit:1001')
    );
    expect(customStore.getOtherAccountsBytes('hnit:1002')).toBeGreaterThan(0);
    expect(await getOtherAccountsWallpaperBytes('hnit:1002')).toBeGreaterThan(0);

    settingsStore.setTheme('light');
    settingsStore.setColor('sheerPink');
    scheduleStore.setView('semesterView');
    customStore.upsert(authStore.activeAccountId, {
      type: 'add',
      targetHash: '',
      termId: '2025-2026-2',
      name: 'B的自定义课',
      location: 'B302',
      teacher: '',
      weeks: [2],
      weekday: 3,
      sections: [1, 2],
    });

    // Switch back to Account A -> restores A's full preferences, view & custom courses
    expect(switchActiveAccount('hnit:1001')).toBe(true);
    expect(settingsStore.theme).toBe('dark');
    expect(settingsStore.color).toBe('iceBlue');
    expect(settingsStore.language).toBe('en');
    expect(settingsStore.showWeekend).toBe(false);
    expect(scheduleStore.viewType).toBe('dayView');
    expect(customStore.getForTerm('hnit:1001', '2025-2026-2').map((c) => c.name)).toEqual([
      'A的自定义课',
    ]);

    // Wait microtask for async wallpaper hydration
    await new Promise((r) => setTimeout(r, 15));
    expect(settingsStore.hasWallpaper).toBe(true);

    // Sign out A -> purges A chunk atomically (including embedded wallpaper), auto-switches to B cleanly
    const signOutRes = signOutAccount('hnit:1001');
    expect(signOutRes.switchedTo?.id).toBe('hnit:1002');
    expect(window.localStorage.getItem(getAccountStorageKey('hnit:1001'))).toBeNull();
    expect(await getOtherAccountsWallpaperBytes('hnit:1002')).toBe(0);
    expect(customStore.getForTerm('hnit:1001', '2025-2026-2')).toHaveLength(0);

    // B remains intact
    expect(settingsStore.theme).toBe('light');
    expect(settingsStore.color).toBe('sheerPink');
    expect(scheduleStore.viewType).toBe('semesterView');
    expect(customStore.getForTerm('hnit:1002', '2025-2026-2').map((c) => c.name)).toEqual([
      'B的自定义课',
    ]);
  });

  it('discards stale schedule response if user switches account mid-flight', async () => {
    vi.spyOn(endpoints, 'getSchools').mockResolvedValue({ schools: [] });
    vi.spyOn(endpoints, 'login')
      .mockResolvedValueOnce({
        sessionToken: 'tok_1001',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1001',
        user: { school: 'hnit', studentId: '1001', name: '1001' },
      })
      .mockResolvedValueOnce({
        sessionToken: 'tok_1002',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1002',
        user: { school: 'hnit', studentId: '1002', name: '1002' },
      });

    let resolveScheduleA!: (val: ScheduleResponse) => void;
    const schedulePromiseA = new Promise<ScheduleResponse>((resolve) => {
      resolveScheduleA = resolve;
    });

    vi.spyOn(endpoints, 'getSchedule')
      .mockImplementationOnce(async () => schedulePromiseA)
      .mockRejectedValueOnce(new Error('skip B fetch'));

    const authStore = useAuthStore();
    const scheduleStore = useScheduleStore();

    await authStore.performLogin({ school: 'hnit', account: '1001', password: 'p1' });
    await authStore.performLogin({ school: 'hnit', account: '1002', password: 'p2' });
    authStore.switchAccount(makeAccountId('hnit', '1001'));

    const pendingA = scheduleStore.refresh({ scope: 'all' });
    switchActiveAccount(makeAccountId('hnit', '1002'));

    resolveScheduleA(makeSampleSchedule('账号A延迟课表'));
    await pendingA;

    expect(authStore.activeAccountId).toBe('hnit:1002');
    expect(scheduleStore.scheduleData).toBeNull();
    expect(readAccountSection('hnit:1002', 'scheduleCache', null)).toBeNull();
    expect(readAccountSection('hnit:1001', 'scheduleCache', null)).toBeNull();
  });

  it('prevents 401 refresh/retry from firing for an already switched-out account', async () => {
    let activeKey = 'hnit:1001';
    let token = 'tok_A_expired';
    let refreshCalls = 0;

    configureApiAuthHooks({
      getToken: () => token,
      getAccountKey: () => activeKey,
      refreshSession: async () => {
        refreshCalls += 1;
        return 'tok_B_should_not_run';
      },
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      // Simulate account switch happening while A's request was in flight
      activeKey = 'hnit:1002';
      token = 'tok_B_valid';
      return new Response(
        JSON.stringify({ code: 'SESSION_EXPIRED', message: 'Expired' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    });

    await expect(endpoints.getMe()).rejects.toMatchObject({
      code: 'SESSION_EXPIRED',
    });
    expect(refreshCalls).toBe(0);
  });

  it('purges orphaned per-account data while preserving active account and guest scope', async () => {
    vi.spyOn(endpoints, 'login')
      .mockResolvedValueOnce({
        sessionToken: 'tok_1001',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1001',
        user: { school: 'hnit', studentId: '1001', name: '1001' },
      })
      .mockResolvedValueOnce({
        sessionToken: 'tok_1002',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1002',
        user: { school: 'hnit', studentId: '1002', name: '1002' },
      });

    const authStore = useAuthStore();
    const settingsStore = useSettingsStore();
    const customStore = useCustomCoursesStore();

    await authStore.performLogin({ school: 'hnit', account: '1001', password: 'p1' });
    settingsStore.loadForAccount('hnit:1001');
    settingsStore.setTheme('dark');

    // Simulate an orphaned chunk left behind from a previously signed-out account and guest session
    const orphanId = 'hnit:ghost_999';
    writeAccountSection(orphanId, 'scheduleCache', { data: {} });
    writeAccountSection(orphanId, 'scheduleView', 'dayView');
    writeAccountSection(orphanId, 'settings', { theme: 'light' });
    writeAccountSection(orphanId, 'wallpaper', 'data:image/png;base64,ORPHAN');
    writeAccountSection(GUEST_SCOPE, 'settings', { theme: 'dark' });
    customStore.upsert(orphanId, {
      type: 'add',
      targetHash: '',
      termId: '2025-2026-2',
      name: '残留课程',
      location: '',
      teacher: '',
      weeks: [1],
      weekday: 1,
      sections: [1],
    });

    await purgeOrphanedAccountData();

    expect(window.localStorage.getItem(getAccountStorageKey(orphanId))).toBeNull();
    expect(customStore.getOtherAccountsBytes('hnit:1001')).toBe(0);
    expect(await getOtherAccountsWallpaperBytes('hnit:1001')).toBe(0);
    expect(measureAccountBuckets('hnit:1001').otherAccounts).toBe(0);

    // Active account and guest scope stay untouched
    expect(readAccountSection('hnit:1001', 'settings', null)).not.toBeNull();
    expect(readAccountSection(GUEST_SCOPE, 'settings', null)).not.toBeNull();
  });

  it('exposes scheduleStore.currentTermId from schedule data', async () => {
    vi.spyOn(endpoints, 'login').mockResolvedValue({
      sessionToken: 'tok_term',
      expiresAt: 1999999999,
      school: 'hnit',
      account: '1001',
      user: { school: 'hnit', studentId: '1001', name: '1001' },
    });
    vi.spyOn(endpoints, 'getSchedule').mockResolvedValue(makeSampleSchedule('高等数学'));

    const authStore = useAuthStore();
    const scheduleStore = useScheduleStore();
    await authStore.performLogin({ school: 'hnit', account: '1001', password: 'p1' });
    await scheduleStore.refresh({ scope: 'all' });

    expect(scheduleStore.currentTermId).toBe('2025-2026-2');
  });

  it('does not hijack activeAccountId or resurrect removed account during submitInteractiveReauth', async () => {
    const loginSpy = vi.spyOn(endpoints, 'login');
    loginSpy
      .mockResolvedValueOnce({
        sessionToken: 'tok_A_1',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1001',
        user: { school: 'hnit', studentId: '1001', name: '1001' },
      })
      .mockResolvedValueOnce({
        sessionToken: 'tok_B_1',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1002',
        user: { school: 'hnit', studentId: '1002', name: '1002' },
      });

    let resolveReauth!: (res: LoginResponse) => void;
    const reauthPromise = new Promise<LoginResponse>((resolve) => {
      resolveReauth = resolve;
    });
    loginSpy.mockImplementationOnce(async () => reauthPromise);

    const authStore = useAuthStore();
    await authStore.performLogin({ school: 'hnit', account: '1001', password: 'p1' });
    await authStore.performLogin({ school: 'hnit', account: '1002', password: 'p2' });
    authStore.accounts = authStore.accounts.map((a) =>
      a.id === 'hnit:1001' ? { ...a, encryptedCredential: '' } : a
    );
    authStore.switchAccount('hnit:1001');

    // Trigger 401 interactive reauth for A
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'SESSION_EXPIRED', message: 'Expired' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const pendingApi = endpoints.getMe().catch((err) => err);
    await new Promise((r) => setTimeout(r, 10));
    expect(authStore.reauthPrompt.open).toBe(true);
    expect(authStore.reauthPrompt.accountId).toBe('hnit:1001');

    const submitTask = authStore.submitInteractiveReauth({ password: 'p1' });

    // Remove Account A mid-flight while reauth login is in flight -> switches to B
    authStore.removeAccount('hnit:1001');
    expect(authStore.activeAccountId).toBe('hnit:1002');

    resolveReauth({
      sessionToken: 'tok_A_new',
      expiresAt: 1999999999,
      school: 'hnit',
      account: '1001',
      user: { school: 'hnit', studentId: '1001', name: '1001' },
    });
    await submitTask;
    await pendingApi;

    expect(authStore.activeAccountId).toBe('hnit:1002');
    expect(authStore.accounts.some((a) => a.id === 'hnit:1001')).toBe(false);
    expect(authStore.reauthPrompt.open).toBe(false);
  });

  it('closes pending reauthPrompt when logging into a different account', async () => {
    vi.spyOn(endpoints, 'login')
      .mockResolvedValueOnce({
        sessionToken: 'tok_A',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1001',
        user: { school: 'hnit', studentId: '1001', name: '1001' },
      })
      .mockResolvedValueOnce({
        sessionToken: 'tok_B',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1002',
        user: { school: 'hnit', studentId: '1002', name: '1002' },
      });

    const authStore = useAuthStore();
    await authStore.performLogin({ school: 'hnit', account: '1001', password: 'p1' });
    authStore.accounts = authStore.accounts.map((a) =>
      a.id === 'hnit:1001' ? { ...a, encryptedCredential: '' } : a
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'SESSION_EXPIRED', message: 'Expired' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const pendingApi = endpoints.getMe().catch((err) => err);
    await new Promise((r) => setTimeout(r, 10));
    expect(authStore.reauthPrompt.open).toBe(true);
    expect(authStore.reauthPrompt.requiresPassword).toBe(true);

    // Log into B directly while A's reauth prompt is open
    await authStore.performLogin({ school: 'hnit', account: '1002', password: 'p2' });
    await pendingApi;

    expect(authStore.activeAccountId).toBe('hnit:1002');
    expect(authStore.reauthPrompt.open).toBe(false);
  });

  it('syncs backend auto-relogin session headers, clears credential on CREDENTIAL_KEY_EXPIRED, and reuses 428 CaptchaChallenge', async () => {
    const loginSpy = vi
      .spyOn(endpoints, 'login')
      .mockResolvedValueOnce({
        sessionToken: 'tok_initial',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1001',
        user: { school: 'hnit', studentId: '1001', name: '1001' },
      })
      .mockResolvedValueOnce({
        sessionToken: 'tok_usc',
        expiresAt: 1999999999,
        school: 'usc',
        account: '2002',
        user: { school: 'usc', studentId: '2002', name: '2002' },
      });

    const authStore = useAuthStore();
    await authStore.performLogin({ school: 'hnit', account: '1001', password: 'p1' });
    expect(isEncryptedCredential(authStore.accounts[0]?.encryptedCredential)).toBe(true);

    // 1. Backend auto-relogin emits refreshed session headers directly on 200 OK
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'OK', data: { school: 'hnit', studentId: '1001' } }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'X-XYKCB-Session-Token': 'tok_backend_relogin',
          'X-XYKCB-Session-Expires-At': '2000000888',
        },
      })
    );

    const me = await endpoints.getMe();
    expect(me.studentId).toBe('1001');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(loginSpy).toHaveBeenCalledTimes(1);
    expect(authStore.accounts[0]?.sessionToken).toBe('tok_backend_relogin');
    expect(authStore.accounts[0]?.expiresAt).toBe(2000000888);
    expect(authStore.reauthPrompt.open).toBe(false);

    // 2. If backend returns 401 CREDENTIAL_KEY_EXPIRED -> clears stored encryptedCredential and opens password reauth prompt
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'CREDENTIAL_KEY_EXPIRED', message: 'Key rotated' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const pendingTask = endpoints.getMe().catch((e) => e);
    await new Promise((r) => setTimeout(r, 15));

    expect(authStore.accounts[0]?.encryptedCredential).toBe('');
    expect(authStore.reauthPrompt.open).toBe(true);
    expect(authStore.reauthPrompt.requiresPassword).toBe(true);

    authStore.cancelInteractiveReauth();
    await pendingTask;

    // 3. Captcha school 428 CAPTCHA_REQUIRED -> opens captcha ReauthDrawer directly with embedded challenge and no password prompt
    const getCaptchaSpy = vi.spyOn(endpoints, 'getCaptcha');
    await authStore.performLogin({ school: 'usc', account: '2002', password: 'p2' });
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 'CAPTCHA_REQUIRED',
          message: 'Captcha verification is required',
          data: {
            challengeToken: 'chg_usc_1',
            imageDataUrl: 'data:image/png;base64,CCCC',
            expiresAt: 2000000999,
          },
        }),
        {
          status: 428,
          headers: { 'Content-Type': 'application/json' },
        }
      )
    );
    const uscPendingTask = endpoints.getMe().catch((e) => e);
    await new Promise((r) => setTimeout(r, 15));

    expect(getCaptchaSpy).not.toHaveBeenCalled();
    expect(authStore.reauthPrompt.open).toBe(true);
    expect(authStore.reauthPrompt.requiresPassword).toBe(false);
    expect(authStore.reauthPrompt.captcha?.challengeToken).toBe('chg_usc_1');

    authStore.cancelInteractiveReauth();
    await uscPendingTask;
  });

  it('resets toast pause lock when replacing an active toast', async () => {
    const toast = useToast();
    toast.show('First toast', 'info', 200);
    toast.pauseDismiss();
    toast.show('Second toast', 'success', 40);
    expect(toast.toasts.value[0]?.message).toBe('Second toast');

    await new Promise((r) => setTimeout(r, 70));
    expect(toast.toasts.value).toHaveLength(0);
  });

  it('detects stale schedule caches on age or ended semester and respects 24h schools cache TTL', async () => {
    const sample = makeSampleSchedule('信号与系统');
    sample.terms[0] = {
      ...sample.terms[0],
      startDate: '2026-03-02',
      totalWeeks: 20,
    };

    const nowMs = Date.UTC(2026, 3, 1);
    expect(
      isScheduleCacheStale({ data: sample, selectedTermId: '2025-2026-2', cachedAt: nowMs }, '2026-04-01', nowMs)
    ).toBe(false);

    // Older than 7 days -> stale
    expect(
      isScheduleCacheStale(
        { data: sample, selectedTermId: '2025-2026-2', cachedAt: nowMs - SCHEDULE_CACHE_MAX_AGE_MS - 1000 },
        '2026-04-01',
        nowMs
      )
    ).toBe(true);

    // Past end of 20-week semester (2026-03-02 + 140 days = 2026-07-20) -> stale
    expect(
      isScheduleCacheStale({ data: sample, selectedTermId: '2025-2026-2', cachedAt: nowMs }, '2026-07-21', nowMs)
    ).toBe(true);

    // fetchSchools caches for 24h unless forced
    const getSchoolsSpy = vi.spyOn(endpoints, 'getSchools').mockResolvedValue({
      schools: [
        {
          id: 'hnit',
          name: { 'zh-cn': '湖南工学院', en: 'HNIT' },
          loginType: 'password',
          requiresCaptcha: false,
          capabilities: ['schedule'],
        },
      ],
    });
    const authStore = useAuthStore();
    await authStore.fetchSchools();
    await authStore.fetchSchools();
    expect(getSchoolsSpy).toHaveBeenCalledTimes(1);

    await authStore.fetchSchools(true);
    expect(getSchoolsSpy).toHaveBeenCalledTimes(2);
  });

  it('preserves original cachedAt on hydrateFromCache and keeps other terms during single-term merge refresh', async () => {
    const authStore = useAuthStore();
    authStore.accounts = [
      {
        id: 'hnit:1001',
        school: 'hnit',
        account: '1001',
        sessionToken: 'tok_1001',
        expiresAt: 1999999999,
        encryptedCredential: 'xykcb-cred1.testkey.abc',
        user: { school: 'hnit', studentId: '1001', name: '同学_1001' },
        lastActiveAt: Date.now(),
      },
    ];
    authStore.activeAccountId = 'hnit:1001';

    const originalCachedAt = Date.now() - 3 * 24 * 60 * 60 * 1000;
    const twoTermSchedule: ScheduleResponse = {
      currentTermId: '2025-2026-2',
      activeTermId: '2025-2026-2',
      availableTerms: [
        { termId: '2025-2026-2', name: '2025-2026-2' },
        { termId: '2025-2026-1', name: '2025-2026-1' },
      ],
      terms: [
        {
          termId: '2025-2026-2',
          name: '2025-2026-2',
          startDate: '2026-03-02',
          totalWeeks: 20,
          timeSlots: [{ section: 1, start: '08:00', end: '08:45', periodGroup: 1 }],
          mergeableSections: [],
        },
        {
          termId: '2025-2026-1',
          name: '2025-2026-1',
          startDate: '2025-09-01',
          totalWeeks: 20,
          timeSlots: [{ section: 1, start: '08:00', end: '08:45', periodGroup: 1 }],
          mergeableSections: [],
        },
      ],
      courses: [
        {
          id: 'c_spring',
          termId: '2025-2026-2',
          name: '编译原理',
          location: 'A101',
          teacher: '王老师',
          weeks: [1, 2],
          weekday: 1,
          sections: [1],
        },
        {
          id: 'c_autumn_old',
          termId: '2025-2026-1',
          name: '旧数字逻辑',
          location: 'B202',
          teacher: '李老师',
          weeks: [1],
          weekday: 2,
          sections: [1],
        },
      ],
      unscheduledCourses: [],
    };

    writeAccountSection('hnit:1001', 'scheduleCache', {
      data: twoTermSchedule,
      selectedTermId: '2025-2026-2',
      cachedAt: originalCachedAt,
    });

    const scheduleStore = useScheduleStore();
    expect(scheduleStore.hydrateFromCache()).toBe(true);
    expect(scheduleStore.scheduleData?.courses).toHaveLength(2);

    // Hydrating cache must not bump cachedAt in storage
    const storedAfterHydrate = readAccountSection<{ cachedAt?: number } | null>(
      'hnit:1001',
      'scheduleCache',
      null
    );
    expect(storedAfterHydrate?.cachedAt).toBe(originalCachedAt);

    // Switching/merging a single term replaces only that term and retains other terms
    vi.spyOn(endpoints, 'getSchedule').mockResolvedValueOnce({
      currentTermId: '2025-2026-2',
      activeTermId: '2025-2026-1',
      availableTerms: [{ termId: '2025-2026-1', name: '2025-2026-1' }],
      terms: [twoTermSchedule.terms[1]],
      courses: [
        {
          id: 'c_autumn_new',
          termId: '2025-2026-1',
          name: '新信号处理',
          location: 'C303',
          teacher: '赵老师',
          weeks: [1, 2],
          weekday: 3,
          sections: [1],
        },
      ],
      unscheduledCourses: [],
    });

    await scheduleStore.refresh({
      termId: '2025-2026-1',
      scope: 'term',
      merge: true,
      includePartner: false,
    });

    const courseNames = (scheduleStore.scheduleData?.courses || []).map((c) => c.name);
    expect(courseNames).toContain('编译原理');
    expect(courseNames).toContain('新信号处理');
    expect(courseNames).not.toContain('旧数字逻辑');
  });

  it('stores localized reauthPrompt.error and ignores stale submitInteractiveReauth completion after account switch', async () => {
    const loginSpy = vi
      .spyOn(endpoints, 'login')
      .mockResolvedValueOnce({
        sessionToken: 'tok_1001',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1001',
        user: { school: 'hnit', studentId: '1001', name: '1001' },
      })
      .mockResolvedValueOnce({
        sessionToken: 'tok_1002',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '1002',
        user: { school: 'hnit', studentId: '1002', name: '1002' },
      });

    const authStore = useAuthStore();
    await authStore.performLogin({ school: 'hnit', account: '1001', password: 'p1' });
    await authStore.performLogin({ school: 'hnit', account: '1002', password: 'p2' });
    authStore.switchAccount('hnit:1001');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'CREDENTIAL_KEY_EXPIRED', message: 'Key rotated' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const pendingApi = endpoints.getMe().catch((err) => err);
    await new Promise((r) => setTimeout(r, 15));
    expect(authStore.reauthPrompt.open).toBe(true);

    // 1. Failed submit stores localized formatApiError message
    const apiErr = new ApiError(400, 'CAPTCHA_INVALID', 'Raw upstream message');
    loginSpy.mockRejectedValueOnce(apiErr);
    await expect(authStore.submitInteractiveReauth({ password: 'wrong' })).rejects.toBe(apiErr);
    expect(authStore.reauthPrompt.open).toBe(true);
    expect(authStore.reauthPrompt.error).toBe(formatApiError(apiErr));

    // 2. Switching account mid-flight cancels in-flight submitInteractiveReauth commit
    let resolveLateLogin!: (res: LoginResponse) => void;
    const lateLoginPromise = new Promise<LoginResponse>((resolve) => {
      resolveLateLogin = resolve;
    });
    loginSpy.mockImplementationOnce(() => lateLoginPromise);

    const submitTask = authStore.submitInteractiveReauth({ password: 'p1' });
    await new Promise((r) => setTimeout(r, 10));

    authStore.switchAccount('hnit:1002');
    expect(authStore.reauthPrompt.open).toBe(false);

    resolveLateLogin({
      sessionToken: 'tok_stale_reauth',
      expiresAt: 2000000999,
      school: 'hnit',
      account: '1001',
      user: { school: 'hnit', studentId: '1001', name: '1001' },
    });

    await Promise.allSettled([submitTask, pendingApi]);
    expect(await submitTask).toBe(false);
    expect(authStore.activeAccountId).toBe('hnit:1002');
    expect(authStore.reauthPrompt.open).toBe(false);
    expect(authStore.accounts.find((a) => a.id === 'hnit:1001')?.sessionToken).toBe('tok_1001');
  });

  it('stores per-account data in isolated xykcb:account chunks and dedicated xykcb:wallpaper keys', async () => {
    vi.spyOn(endpoints, 'getSchools').mockResolvedValue({ schools: [] });
    vi.spyOn(endpoints, 'login')
      .mockResolvedValueOnce({
        sessionToken: 'tok_c1',
        expiresAt: 1999999999,
        school: 'hnit',
        account: '3001',
        user: { school: 'hnit', studentId: '3001', name: '甲' },
      })
      .mockResolvedValueOnce({
        sessionToken: 'tok_c2',
        expiresAt: 1999999999,
        school: 'usc',
        account: '3002',
        user: { school: 'usc', studentId: '3002', name: '乙' },
      });

    const authStore = useAuthStore();
    const settingsStore = useSettingsStore();
    const customStore = useCustomCoursesStore();

    await authStore.performLogin({ school: 'hnit', account: '3001', password: 'p1' });
    settingsStore.loadForAccount('hnit:3001');
    settingsStore.setTheme('dark');
    const wpRes = await settingsStore.setWallpaperFile(
      new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], 'a.svg', {
        type: 'image/svg+xml',
      })
    );
    expect(wpRes).toEqual({ ok: true });
    customStore.upsert('hnit:3001', {
      type: 'add',
      targetHash: '',
      termId: '2025-2026-2',
      name: '甲的专属课',
      location: 'A101',
      teacher: '王老师',
      weeks: [1],
      weekday: 1,
      sections: [1],
    });

    await authStore.performLogin({ school: 'usc', account: '3002', password: 'p2' });
    settingsStore.loadForAccount('usc:3002');
    settingsStore.setTheme('light');

    const lsKeys = Array.from({ length: window.localStorage.length }, (_, i) =>
      window.localStorage.key(i)
    ).filter((k): k is string => Boolean(k));
    expect(lsKeys.sort()).toEqual(
      [
        COMMON_STORAGE_KEY,
        getAccountStorageKey('hnit:3001'),
        getAccountStorageKey('usc:3002'),
        getWallpaperStorageKey('hnit:3001'),
      ].sort()
    );

    expect(readAccountSection<{ theme?: string } | null>('hnit:3001', 'settings', null)?.theme).toBe(
      'dark'
    );
    expect(readAccountSection<string>('hnit:3001', 'wallpaper', '')).toContain('data:image/svg+xml');
    expect(readAccountSection<{ theme?: string } | null>('usc:3002', 'settings', null)?.theme).toBe(
      'light'
    );
    expect(measureAccountBuckets('hnit:3001').wallpaper).toBeGreaterThan(0);
    expect(measureAccountBuckets('usc:3002').otherAccounts).toBeGreaterThan(
      measureAccountBuckets('hnit:3001').wallpaper
    );
  });

  it('supports offline local accounts with term management, custom courses, switching, and couple space', async () => {
    const getScheduleSpy = vi.spyOn(endpoints, 'getSchedule').mockResolvedValue(
      makeSampleSchedule('教务高数')
    );
    const getMeSpy = vi.spyOn(endpoints, 'getMe');
    vi.spyOn(endpoints, 'getSchools').mockResolvedValue({ schools: [] });
    vi.spyOn(endpoints, 'login').mockResolvedValue({
      sessionToken: 'tok_jw_1',
      expiresAt: 1999999999,
      school: 'hnit',
      account: '1001',
      user: { school: 'hnit', studentId: '1001', name: '教务同学' },
    });

    const authStore = useAuthStore();
    const scheduleStore = useScheduleStore();
    const settingsStore = useSettingsStore();
    const customStore = useCustomCoursesStore();
    const coupleStore = useCoupleSpaceStore();

    const preset10 = getPresetTimeSlots('standard10');
    const localAcc = createLocalAccountSession({
      name: '小雨本地',
      note: '测试学校',
      term: {
        termId: '2025-2026-2',
        name: '2025-2026 第2学期',
        startDate: '2026-03-02',
        totalWeeks: 20,
        timeSlots: preset10.timeSlots,
        mergeableSections: preset10.mergeableSections,
      },
    });

    expect(isLocalAccount(localAcc)).toBe(true);
    expect(authStore.isLoggedIn).toBe(true);
    expect(authStore.isLocalActive).toBe(true);
    expect(authStore.hasCapability('schedule')).toBe(false);
    expect(authStore.hasCapability('grades')).toBe(false);
    expect(scheduleStore.scheduleData?.terms).toHaveLength(1);
    expect(scheduleStore.effectiveTermId).toBe('2025-2026-2');

    // Activating local account never calls JW endpoints
    activateCurrentAccount();
    expect(getScheduleSpy).not.toHaveBeenCalled();
    expect(getMeSpy).not.toHaveBeenCalled();

    // Add a custom course and manage local terms
    customStore.upsert(localAcc.id, {
      type: 'add',
      targetHash: '',
      termId: '2025-2026-2',
      name: '本地排课英语',
      location: 'C205',
      teacher: '陈老师',
      weeks: [1, 2],
      weekday: 2,
      sections: [3, 4],
    });
    expect(scheduleStore.mergedCourses.map((c) => c.name)).toContain('本地排课英语');

    const secondTerm = createDefaultLocalTerm(['2025-2026-2'], 'standard12');
    secondTerm.termId = '2026-2027-1';
    secondTerm.name = '2026-2027 第1学期';
    expect(scheduleStore.upsertLocalTerm(secondTerm, { setAsCurrent: true })).toBe(true);
    expect(scheduleStore.localTerms).toHaveLength(2);
    expect(scheduleStore.currentTermId).toBe('2026-2027-1');

    // Clearing schedule cache must NOT delete localTerms
    scheduleStore.clearLocalSchedule();
    expect(scheduleStore.localTerms).toHaveLength(2);

    expect(scheduleStore.deleteLocalTerm('2026-2027-1')).toBe(true);
    expect(scheduleStore.localTerms).toHaveLength(1);
    expect(scheduleStore.deleteLocalTerm('2025-2026-2')).toBe(false);

    // Sign in a JW account and switch back to local account without relogin
    await authStore.performLogin({ school: 'hnit', account: '1001', password: 'p1' });
    settingsStore.loadForAccount('hnit:1001');
    scheduleStore.loadForAccount({ skipPartnerRemote: true });
    await scheduleStore.refresh({ scope: 'all' });

    expect(switchActiveAccount(localAcc.id)).toBe(true);
    expect(authStore.isLocalActive).toBe(true);
    expect(scheduleStore.effectiveTermId).toBe('2025-2026-2');

    // Signing out JW auto-switches cleanly to remaining local account
    expect(switchActiveAccount('hnit:1001')).toBe(true);
    const signOutJw = signOutAccount('hnit:1001');
    expect(signOutJw.signedOutAll).toBe(false);
    expect(signOutJw.switchedTo?.id).toBe(localAcc.id);
    expect(authStore.isLoggedIn).toBe(true);

    // Two local accounts with differing timeSlots bind cleanly in Couple Space
    const preset12 = getPresetTimeSlots('standard12');
    preset12.timeSlots[0] = { section: 1, start: '08:30', end: '09:15', periodGroup: 1 };
    const partnerLocal = createLocalAccountSession({
      name: 'TA本地',
      term: {
        termId: '2025-2026-2',
        name: '2025-2026 第2学期',
        startDate: '2026-03-02',
        totalWeeks: 20,
        timeSlots: preset12.timeSlots,
        mergeableSections: preset12.mergeableSections,
      },
    });
    customStore.upsert(partnerLocal.id, {
      type: 'add',
      targetHash: '',
      termId: '2025-2026-2',
      name: 'TA的线性代数',
      location: 'D101',
      teacher: '刘老师',
      weeks: [1],
      weekday: 2,
      sections: [1, 2],
    });

    expect(switchActiveAccount(localAcc.id)).toBe(true);
    expect(coupleStore.bind(localAcc.id, partnerLocal.id)).toBe(true);
    scheduleStore.syncPartnerForActiveAccount();
    expect(scheduleStore.isCrossSchoolCouple).toBe(true);
    expect(scheduleStore.mergedCourses.map((c) => c.name)).toContain('TA的线性代数');

    // Update inactive local account profile & manage its terms without switching
    expect(
      authStore.updateLocalAccountProfile(partnerLocal.id, {
        name: 'TA本地（已改名）',
        note: '新学校备注',
      })
    ).toBe(true);
    const updatedPartner = authStore.accounts.find((a) => a.id === partnerLocal.id);
    expect(updatedPartner?.user?.name).toBe('TA本地（已改名）');
    expect(updatedPartner?.user?.academy).toBe('新学校备注');

    const extraPartnerTerm = createDefaultLocalTerm(['2025-2026-2'], 'standard10');
    extraPartnerTerm.termId = '2026-2027-1';
    extraPartnerTerm.name = '伴侣新学期';
    expect(
      scheduleStore.upsertLocalTerm(extraPartnerTerm, {
        setAsCurrent: true,
        accountId: partnerLocal.id,
      })
    ).toBe(true);
    expect(scheduleStore.getLocalTermsState(partnerLocal.id).terms).toHaveLength(2);
    expect(scheduleStore.getLocalTermsState(partnerLocal.id).currentTermId).toBe('2026-2027-1');

    expect(scheduleStore.setCurrentLocalTerm('2025-2026-2', partnerLocal.id)).toBe(true);
    expect(scheduleStore.getLocalTermsState(partnerLocal.id).currentTermId).toBe('2025-2026-2');

    customStore.upsert(partnerLocal.id, {
      type: 'add',
      targetHash: '',
      termId: '2026-2027-1',
      name: '待删除学期课程',
      location: '',
      teacher: '',
      weeks: [1],
      weekday: 1,
      sections: [1],
    });
    expect(customStore.getForTerm(partnerLocal.id, '2026-2027-1')).toHaveLength(1);

    expect(scheduleStore.deleteLocalTerm('2026-2027-1', partnerLocal.id)).toBe(true);
    expect(scheduleStore.getLocalTermsState(partnerLocal.id).terms).toHaveLength(1);
    expect(customStore.getForTerm(partnerLocal.id, '2026-2027-1')).toEqual([]);
    expect(authStore.activeAccountId).toBe(localAcc.id);
  });
});
