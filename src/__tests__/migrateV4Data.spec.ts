import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as endpoints from '@/api/endpoints';
import {
  COMMON_STORAGE_KEY,
  GUEST_SCOPE,
  readAccountChunk,
  readCommonChunk,
  writeAccountChunk,
  writeCommonSection,
} from '@/platform/localDataStore';
import {
  migrateV4DataSilently,
  V4_MIGRATED_SESSION_TOKEN,
} from '@/platform/migrateV4Data';
import { activateCurrentAccount } from '@/stores/accountSession';
import { useAuthStore } from '@/stores/auth';
import { useCustomCoursesStore } from '@/stores/customCourses';
import { useScheduleStore } from '@/stores/schedule';
import { useSettingsStore } from '@/stores/settings';
import { clearCachedPublicKey, isEncryptedCredential } from '@/utils/credentialCrypto';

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

function seedFullV4Storage(): void {
  window.localStorage.setItem(
    'login_user',
    JSON.stringify({
      school: 'hnit_a',
      schoolDefinition: { id: 1, desc_key: 'hnit_a', 'zh-cn': '湖南工学院（移动端）' },
      account: '20240001',
      password: 'secret_password',
      isLoggedIn: true,
    })
  );

  window.localStorage.setItem(
    'course_data',
    JSON.stringify({
      terms: {
        '2025-2026-2': {
          termId: '2025-2026-2',
          schoolId: 'hnit_a',
          totalWeeks: 20,
          startDate: '2026-03-02',
          timeSlots: [
            { section: 1, start: '08:00', end: '08:45', periodGroup: 1 },
            { section: 2, start: '08:55', end: '09:40', periodGroup: 1 },
            { section: 3, start: '10:00', end: '10:45', periodGroup: 2 },
            { section: 4, start: '10:55', end: '11:40', periodGroup: 2 },
          ],
          mergeableSections: ['1-2', '3-4'],
        },
      },
      coursesByHash: {
        hash_math: {
          hash: 'hash_math',
          termId: '2025-2026-2',
          rawId: 'MATH101',
          name: '高等数学',
          location: '一教101',
          teacher: '王老师',
          weeks: [1, 2, 3],
          weekday: 1,
          sections: [1, 2],
        },
      },
      courseHashesByTerm: {
        '2025-2026-2': ['hash_math'],
      },
    })
  );

  window.localStorage.setItem(
    'schedule_custom_courses',
    JSON.stringify({
      hnit_a: {
        '2025-2026-2': [
          {
            id: 'ovr_1',
            type: 'override',
            targetHash: 'hash_math',
            termId: '2025-2026-2',
            name: '高等数学(改)',
            location: '二教202',
            teacher: '李老师',
            weeks: [1, 2, 3, 4],
            weekday: 1,
            sections: [1, 2],
            updatedAt: 1000,
          },
        ],
      },
      hnit_b: {
        '2025-2026-2': [
          {
            id: 'add_1',
            type: 'add',
            targetHash: '',
            termId: '2025-2026-2',
            name: '晚间自习',
            location: '图书馆',
            teacher: '',
            weeks: [2, 3],
            weekday: 3,
            sections: [3, 4],
            updatedAt: 2000,
          },
        ],
      },
    })
  );

  window.localStorage.setItem('schedule_view', 'dayView');
  window.localStorage.setItem('setting_language', 'en');
  window.localStorage.setItem('setting_theme', 'dark');
  window.localStorage.setItem('setting_font', 'MiSansVF');
  window.localStorage.setItem('setting_color', 'iceBlue');
  window.localStorage.setItem('setting_showWeekend', 'false');
  window.localStorage.setItem('setting_showTeacher', 'false');
  window.localStorage.setItem('setting_showBorder', 'false');
  window.localStorage.setItem('setting_showLargeSection', 'false');
  window.localStorage.setItem('setting_autoUpdate', 'true');
  window.localStorage.setItem('setting_watermarkEnabled', 'false');
  window.localStorage.setItem('setting_watermark', '20240001');
  window.localStorage.setItem('localWelcomeVersion', '260209');
  window.localStorage.setItem('notice_latest', '10');
  window.localStorage.setItem('setting_app_type', 'web');
}

describe('silent v4 -> v5 migration', () => {
  let testPublicKeyPem = '';
  const originalIndexedDB = globalThis.indexedDB;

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
  });

  afterEach(() => {
    clearCachedPublicKey();
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDB,
      configurable: true,
      writable: true,
    });
  });

  it('is a zero-overhead no-op when localStorage is empty or only contains v5 keys', async () => {
    const deleteDatabaseMock = vi.fn().mockReturnValue({});
    Object.defineProperty(globalThis, 'indexedDB', {
      value: { deleteDatabase: deleteDatabaseMock },
      configurable: true,
      writable: true,
    });

    // 1. Empty localStorage: 0 reads, 0 key scans, 0 writes, 0 deletes, 0 IndexedDB touches
    const getSpy = vi.spyOn(window.localStorage, 'getItem');
    const setSpy = vi.spyOn(window.localStorage, 'setItem');
    const removeSpy = vi.spyOn(window.localStorage, 'removeItem');
    const keySpy = vi.spyOn(window.localStorage, 'key');

    await migrateV4DataSilently();

    expect(getSpy).not.toHaveBeenCalled();
    expect(keySpy).not.toHaveBeenCalled();
    expect(setSpy).not.toHaveBeenCalled();
    expect(removeSpy).not.toHaveBeenCalled();
    expect(deleteDatabaseMock).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(COMMON_STORAGE_KEY)).toBeNull();

    // 2. Only v5 keys present: key() scans existing keys, 0 getItem/setItem/removeItem/IDB calls
    writeCommonSection('auth', {
      activeAccountId: 'hnit:20240001',
      accounts: [
        {
          id: 'hnit:20240001',
          kind: 'jw',
          school: 'hnit',
          account: '20240001',
          sessionToken: 'v5_tok',
          expiresAt: Date.now() + 3600_000,
          encryptedCredential: '',
          user: { school: 'hnit', studentId: '20240001' },
          lastActiveAt: Date.now(),
        },
      ],
    });
    writeAccountChunk('hnit:20240001', { settings: { theme: 'dark' } });

    getSpy.mockClear();
    setSpy.mockClear();
    removeSpy.mockClear();
    keySpy.mockClear();
    deleteDatabaseMock.mockClear();

    await migrateV4DataSilently();

    expect(keySpy).toHaveBeenCalledTimes(2);
    expect(getSpy).not.toHaveBeenCalled();
    expect(setSpy).not.toHaveBeenCalled();
    expect(removeSpy).not.toHaveBeenCalled();
    expect(deleteDatabaseMock).not.toHaveBeenCalled();
    expect(readAccountChunk('hnit:20240001').settings).toMatchObject({ theme: 'dark' });
  });

  it('removes only v4 keys that actually existed during cleanup', async () => {
    window.localStorage.setItem('setting_theme', 'dark');
    const removeSpy = vi.spyOn(window.localStorage, 'removeItem');

    await migrateV4DataSilently();

    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(removeSpy).toHaveBeenCalledWith('setting_theme');
    expect(readAccountChunk(GUEST_SCOPE).settings).toMatchObject({ theme: 'dark' });
  });

  it('migrates logged-in v4 account, schedule, custom courses, settings, and removes legacy keys', async () => {
    const deleteDatabaseMock = vi.fn().mockReturnValue({});
    Object.defineProperty(globalThis, 'indexedDB', {
      value: { deleteDatabase: deleteDatabaseMock },
      configurable: true,
      writable: true,
    });

    vi.spyOn(endpoints, 'getAuthPublicKey').mockRejectedValue(new Error('offline'));

    seedFullV4Storage();

    const pinia = createPinia();
    setActivePinia(pinia);

    // Trigger synchronous storage migration and immediately verify before network settles
    const migrationPromise = migrateV4DataSilently(pinia);

    // 1. Auth migrated synchronously with normalized school ID
    const common = readCommonChunk();
    const auth = common.auth as {
      activeAccountId: string;
      accounts: Array<{
        id: string;
        school: string;
        account: string;
        sessionToken: string;
        user: { school: string; studentId: string } | null;
      }>;
    };
    expect(auth.activeAccountId).toBe('hnit:20240001');
    expect(auth.accounts).toHaveLength(1);
    expect(auth.accounts[0]).toMatchObject({
      id: 'hnit:20240001',
      school: 'hnit',
      account: '20240001',
      sessionToken: V4_MIGRATED_SESSION_TOKEN,
      user: { school: 'hnit', studentId: '20240001' },
    });

    // 2. Account chunk populated with scheduleCache, merged customCourses (hnit_a + hnit_b), settings, scheduleView
    const chunk = readAccountChunk('hnit:20240001');
    expect(chunk.scheduleView).toBe('dayView');
    expect(chunk.settings).toMatchObject({
      theme: 'dark',
      color: 'iceBlue',
      font: 'MiSansVF',
      language: 'en',
      showWeekend: false,
      showTeacher: false,
      showGridLines: false,
      largeSection: false,
      autoUpdate: true,
      watermarkEnabled: false,
      watermark: '20240001',
    });

    const scheduleCache = chunk.scheduleCache as {
      data: { courses: Array<{ id: string; courseCode?: string; name: string }> };
      selectedTermId: string;
    };
    expect(scheduleCache.selectedTermId).toBe('2025-2026-2');
    expect(scheduleCache.data.courses[0]).toMatchObject({
      id: 'hash_math',
      courseCode: 'MATH101',
      name: '高等数学',
    });

    expect(chunk.customCourses).toHaveLength(2);

    // 3. All v4 keys removed & old font_cache DB deleted
    expect(window.localStorage.getItem('login_user')).toBeNull();
    expect(window.localStorage.getItem('course_data')).toBeNull();
    expect(window.localStorage.getItem('schedule_custom_courses')).toBeNull();
    expect(window.localStorage.getItem('schedule_view')).toBeNull();
    expect(window.localStorage.getItem('setting_theme')).toBeNull();
    expect(window.localStorage.getItem('localWelcomeVersion')).toBeNull();
    expect(deleteDatabaseMock).toHaveBeenCalledWith('font_cache');

    // 4. Stores hydrate directly from migrated storage without re-auth prompts
    const authStore = useAuthStore(pinia);
    const settingsStore = useSettingsStore(pinia);
    useCustomCoursesStore(pinia);
    const scheduleStore = useScheduleStore(pinia);
    scheduleStore.loadForAccount({ skipPartnerRemote: true });

    expect(authStore.isLoggedIn).toBe(true);
    expect(authStore.reauthPrompt.open).toBe(false);
    expect(settingsStore.showGridLines).toBe(false);
    expect(settingsStore.largeSection).toBe(false);
    expect(settingsStore.theme).toBe('dark');
    expect(settingsStore.color).toBe('iceBlue');
    expect(settingsStore.font).toBe('MiSansVF');
    expect(settingsStore.language).toBe('en');
    expect(settingsStore.watermark).toBe('20240001');

    // Custom override preserved targetHash linkage (`id === 'hash_math'`) and custom add included
    expect(scheduleStore.mergedCourses).toHaveLength(2);
    expect(scheduleStore.mergedCourses.find((c) => c.id === 'hash_math')?.name).toBe('高等数学(改)');
    expect(scheduleStore.mergedCourses.find((c) => c.id === 'add_1')?.name).toBe('晚间自习');

    await expect(migrationPromise).resolves.toBeUndefined();
    expect(authStore.reauthPrompt.open).toBe(false);
  });

  it('migrates logged-out / guest v4 preferences into __guest__ without creating an account', async () => {
    window.localStorage.setItem(
      'login_user',
      JSON.stringify({ school: 'hynu', account: '20240002', password: 'pw', isLoggedIn: false })
    );
    window.localStorage.setItem('setting_theme', 'light');
    window.localStorage.setItem('setting_color', 'sheerPink');
    window.localStorage.setItem('schedule_view', 'semesterView');
    window.localStorage.setItem(
      'course_data',
      JSON.stringify({ terms: { t1: { termId: 't1', totalWeeks: 20, timeSlots: [] } }, coursesByHash: {} })
    );

    await migrateV4DataSilently();

    const common = readCommonChunk();
    expect(common.auth).toBeUndefined();

    const guestChunk = readAccountChunk(GUEST_SCOPE);
    expect(guestChunk.scheduleView).toBe('semesterView');
    expect(guestChunk.settings).toMatchObject({
      theme: 'light',
      color: 'sheerPink',
    });
    expect(guestChunk.scheduleCache).toBeUndefined();
    expect(window.localStorage.getItem('login_user')).toBeNull();
    expect(window.localStorage.getItem('course_data')).toBeNull();
  });

  it('never overwrites existing v5 data when both v4 and v5 data exist', async () => {
    writeCommonSection('auth', {
      activeAccountId: 'hnit:9999',
      accounts: [
        {
          id: 'hnit:9999',
          kind: 'jw',
          school: 'hnit',
          account: '9999',
          sessionToken: 'real_v5_tok',
          expiresAt: Date.now() + 3600_000,
          encryptedCredential: '',
          user: { school: 'hnit', studentId: '9999', name: '现役账号' },
          lastActiveAt: Date.now(),
        },
        {
          id: 'hnit:20240001',
          kind: 'jw',
          school: 'hnit',
          account: '20240001',
          sessionToken: 'existing_tok',
          expiresAt: Date.now() + 3600_000,
          encryptedCredential: '',
          user: { school: 'hnit', studentId: '20240001', name: '旧账号V5数据' },
          lastActiveAt: 100,
        },
      ],
    });
    writeAccountChunk('hnit:20240001', {
      settings: { theme: 'light', color: 'freedomOrange' },
      scheduleView: 'weekView',
      customCourses: [
        {
          id: 'v5_custom',
          type: 'add',
          targetHash: '',
          termId: '2025-2026-2',
          name: 'V5保留课程',
          location: '',
          teacher: '',
          weeks: [1],
          weekday: 1,
          sections: [1],
          updatedAt: 5000,
        },
      ],
    });

    seedFullV4Storage();
    await migrateV4DataSilently();

    const common = readCommonChunk();
    const auth = common.auth as { activeAccountId: string; accounts: Array<{ id: string; sessionToken: string }> };
    expect(auth.activeAccountId).toBe('hnit:9999');
    expect(auth.accounts.find((a) => a.id === 'hnit:20240001')?.sessionToken).toBe('existing_tok');

    const chunk = readAccountChunk('hnit:20240001');
    expect(chunk.settings).toMatchObject({ theme: 'light', color: 'freedomOrange' });
    expect(chunk.scheduleView).toBe('weekView');
    // v5 custom course preserved alongside migrated custom courses
    expect(chunk.customCourses).toHaveLength(3);
  });

  it('silently ignores malformed v4 payloads and storage write errors without throwing', async () => {
    window.localStorage.setItem('login_user', '{corrupt-json');
    window.localStorage.setItem('course_data', 'not-json');
    window.localStorage.setItem('schedule_custom_courses', '[]');
    window.localStorage.setItem('setting_theme', 'invalid-theme');

    await expect(migrateV4DataSilently()).resolves.toBeUndefined();
    expect(window.localStorage.getItem('login_user')).toBeNull();

    // Simulate QuotaExceededError: must stay silent and keep v4 data intact
    seedFullV4Storage();
    const setSpy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    await expect(migrateV4DataSilently()).resolves.toBeUndefined();
    setSpy.mockRestore();
    expect(window.localStorage.getItem('login_user')).not.toBeNull();
  });

  it('silently encrypts v4 password and refreshes session for non-captcha schools', async () => {
    vi.spyOn(endpoints, 'getAuthPublicKey').mockResolvedValue({
      keyId: 'k_mig',
      algorithm: 'RSA-OAEP-256',
      publicKey: testPublicKeyPem,
    });
    const loginSpy = vi.spyOn(endpoints, 'login').mockResolvedValue({
      sessionToken: 'fresh_real_token',
      expiresAt: Date.now() + 7200_000,
      school: 'hnit',
      account: '20240001',
      user: { school: 'hnit', studentId: '20240001', name: '李明' },
    });

    seedFullV4Storage();
    const pinia = createPinia();
    setActivePinia(pinia);

    const pending = migrateV4DataSilently(pinia);
    const authStore = useAuthStore(pinia);
    await pending;

    expect(loginSpy).toHaveBeenCalledTimes(1);
    const updatedAcc = authStore.accounts.find((a) => a.id === 'hnit:20240001');
    expect(updatedAcc?.sessionToken).toBe('fresh_real_token');
    expect(updatedAcc?.user?.name).toBe('李明');
    expect(isEncryptedCredential(updatedAcc?.encryptedCredential)).toBe(true);

    const persistedAuth = readCommonChunk().auth as {
      accounts: Array<{ id: string; sessionToken: string; encryptedCredential: string }>;
    };
    const persistedAcc = persistedAuth.accounts.find((a) => a.id === 'hnit:20240001');
    expect(persistedAcc?.sessionToken).toBe('fresh_real_token');
    expect(isEncryptedCredential(persistedAcc?.encryptedCredential)).toBe(true);
  });

  it('encrypts credential without auto-login for captcha schools like usc', async () => {
    vi.spyOn(endpoints, 'getAuthPublicKey').mockResolvedValue({
      keyId: 'k_usc',
      algorithm: 'RSA-OAEP-256',
      publicKey: testPublicKeyPem,
    });
    const loginSpy = vi.spyOn(endpoints, 'login');

    window.localStorage.setItem(
      'login_user',
      JSON.stringify({ school: 'usc', account: '20240003', password: 'pw', isLoggedIn: true })
    );

    const pinia = createPinia();
    setActivePinia(pinia);
    await migrateV4DataSilently(pinia);

    expect(loginSpy).not.toHaveBeenCalled();
    const acc = useAuthStore(pinia).accounts.find((a) => a.id === 'usc:20240003');
    expect(acc?.sessionToken).toBe(V4_MIGRATED_SESSION_TOKEN);
    expect(isEncryptedCredential(acc?.encryptedCredential)).toBe(true);
  });

  it('waits for in-flight v4 upgrade in activateCurrentAccount without opening ReauthDrawer', async () => {
    let resolveKey!: (val: { keyId: string; algorithm: string; publicKey: string }) => void;
    vi.spyOn(endpoints, 'getAuthPublicKey').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveKey = resolve;
        })
    );
    const callOrder: string[] = [];
    vi.spyOn(endpoints, 'login').mockImplementation(async () => {
      callOrder.push('login');
      return {
        sessionToken: 'fresh_real_token',
        expiresAt: Date.now() + 7200_000,
        school: 'hnit',
        account: '20240001',
        user: { school: 'hnit', studentId: '20240001', name: '李明' },
      };
    });
    vi.spyOn(endpoints, 'getSchools').mockResolvedValue({ schools: [] });
    const scheduleSpy = vi.spyOn(endpoints, 'getSchedule').mockImplementation(async () => {
      callOrder.push('getSchedule');
      return {
        currentTermId: '2025-2026-2',
        activeTermId: '2025-2026-2',
        terms: [],
        availableTerms: [],
        courses: [],
      };
    });

    window.localStorage.setItem(
      'login_user',
      JSON.stringify({ school: 'hnit_a', account: '20240001', password: 'pw', isLoggedIn: true })
    );

    const pinia = createPinia();
    setActivePinia(pinia);

    const migPromise = migrateV4DataSilently(pinia);
    activateCurrentAccount({ syncSettings: false });

    // Before background upgrade completes, startup sync must NOT fire with placeholder token
    expect(scheduleSpy).not.toHaveBeenCalled();
    const authStore = useAuthStore(pinia);
    expect(authStore.reauthPrompt.open).toBe(false);

    resolveKey({
      keyId: 'k_race',
      algorithm: 'RSA-OAEP-256',
      publicKey: testPublicKeyPem,
    });
    await migPromise;
    await Promise.resolve();
    await Promise.resolve();

    expect(authStore.reauthPrompt.open).toBe(false);
    expect(authStore.accounts[0]?.sessionToken).toBe('fresh_real_token');
    expect(callOrder).toEqual(['login', 'getSchedule']);
  });
});
