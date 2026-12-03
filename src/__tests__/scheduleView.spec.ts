import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as endpoints from '@/api/endpoints';
import type { ScheduleResponse } from '@/api/types';
import { i18n } from '@/i18n';
import { useAuthStore } from '@/stores/auth';
import { useScheduleStore } from '@/stores/schedule';
import { useSettingsStore } from '@/stores/settings';
import ScheduleView from '@/views/ScheduleView.vue';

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

function makeSampleSchedule(): ScheduleResponse {
  return {
    currentTermId: '2025-2026-2',
    activeTermId: '2025-2026-2',
    availableTerms: [{ termId: '2025-2026-2', name: '2025-2026-2' }],
    terms: [
      {
        termId: '2025-2026-2',
        startDate: '2026-03-02',
        currentWeek: 1,
        totalWeeks: 20,
        mergeableSections: ['1-2', '3-4'],
        timeSlots: [
          { section: 1, start: '08:00', end: '08:45', periodGroup: 1 },
          { section: 2, start: '08:55', end: '09:40', periodGroup: 1 },
          { section: 3, start: '10:00', end: '10:45', periodGroup: 2 },
          { section: 4, start: '10:55', end: '11:40', periodGroup: 2 },
        ],
      },
    ],
    courses: [
      {
        id: 'os',
        termId: '2025-2026-2',
        name: '操作系统原理',
        teacher: '张海涛',
        location: '计A302',
        weekday: 1,
        sections: [1, 2],
        weeks: [1, 2, 3],
      },
    ],
    unscheduledCourses: [],
  };
}

describe('ScheduleView mount smoke test', () => {
  let rootEl: HTMLElement | null = null;
  let unmountApp: (() => void) | null = null;

  beforeEach(() => {
    ensureLocalStorageMock();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    unmountApp?.();
    unmountApp = null;
    rootEl?.remove();
    rootEl = null;
    vi.restoreAllMocks();
  });

  it('mounts cleanly and renders the timetable grid and courses without runtime warnings', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);

    const authStore = useAuthStore();
    authStore.accounts = [
      {
        id: 'hnit:2023040128',
        school: 'hnit',
        account: '2023040128',
        sessionToken: 'tok_test',
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        encryptedCredential: 'xykcb-cred1.testkey.abc',
        user: null,
        lastActiveAt: Date.now(),
      },
    ];
    authStore.activeAccountId = 'hnit:2023040128';

    const scheduleStore = useScheduleStore();
    scheduleStore.scheduleData = makeSampleSchedule();
    scheduleStore.selectedTermId = '2025-2026-2';

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);

    const vueErrors: unknown[] = [];
    const vueWarnings: string[] = [];

    const app = createApp(ScheduleView);
    app.use(pinia);
    app.use(i18n);
    app.config.errorHandler = (err) => {
      vueErrors.push(err);
    };
    app.config.warnHandler = (msg) => {
      vueWarnings.push(msg);
    };
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await nextTick();
    await nextTick();

    expect(vueErrors).toEqual([]);
    expect(vueWarnings).toEqual([]);
    expect(rootEl.querySelector('#view-schedule')).not.toBeNull();
    expect(rootEl.querySelector('.schedule-toolbar')).not.toBeNull();
    expect(rootEl.querySelector('.schedule-grid-wrap')).not.toBeNull();
    expect(rootEl.textContent).toContain('操作系统原理');

    const settingsStore = useSettingsStore();
    const initialTimes = Array.from(rootEl.querySelectorAll('.slot-time')).map((el) =>
      el.textContent?.trim()
    );
    expect(initialTimes).toContain('08:00');
    expect(initialTimes).toContain('09:40');
    settingsStore.setShowSectionTime(false);
    await nextTick();
    expect(rootEl.querySelectorAll('.slot-time').length).toBe(0);
    settingsStore.setShowSectionTime(true);
    await nextTick();
    expect(rootEl.querySelectorAll('.slot-time').length).toBeGreaterThan(0);
  });

  it('merges multi-slot courses in semesterView and supports switching sessions in the detail panel', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);

    const authStore = useAuthStore();
    authStore.accounts = [
      {
        id: 'hnit:2023040128',
        school: 'hnit',
        account: '2023040128',
        sessionToken: 'tok_test',
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        encryptedCredential: 'xykcb-cred1.testkey.abc',
        user: null,
        lastActiveAt: Date.now(),
      },
    ];
    authStore.activeAccountId = 'hnit:2023040128';

    const schedule = makeSampleSchedule();
    schedule.courses.push(
      {
        id: 'ai_wed',
        termId: '2025-2026-2',
        courseCode: 'AI100',
        name: '人工智能',
        teacher: '解军',
        location: '2609',
        weekday: 3,
        sections: [3, 4],
        weeks: [2, 3, 4, 5, 6, 7, 8, 9, 10],
      },
      {
        id: 'ai_fri_1',
        termId: '2025-2026-2',
        courseCode: 'AI100',
        name: '人工智能',
        teacher: '解军',
        location: '2602',
        weekday: 5,
        sections: [1, 2],
        weeks: [2, 3, 4, 5, 6, 7, 8, 9, 10],
      },
      {
        id: 'ai_fri_2',
        termId: '2025-2026-2',
        courseCode: 'AI100',
        name: '人工智能',
        teacher: '解军',
        location: '2310-2',
        weekday: 5,
        sections: [1, 2],
        weeks: [11, 12, 13, 14, 15, 16],
      }
    );

    const scheduleStore = useScheduleStore();
    scheduleStore.scheduleData = schedule;
    scheduleStore.selectedTermId = '2025-2026-2';
    scheduleStore.setView('semesterView');

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);

    const app = createApp(ScheduleView);
    app.use(pinia);
    app.use(i18n);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    let rows: Element[] = [];
    await vi.waitFor(() => {
      rows = Array.from(rootEl!.querySelectorAll('.semester-row'));
      expect(rows).toHaveLength(2);
    });

    const aiRow = rows.find((row) => row.textContent?.includes('人工智能')) as
      | HTMLButtonElement
      | undefined;
    expect(aiRow).toBeDefined();
    expect(aiRow!.textContent).toContain('2609');
    expect(aiRow!.textContent).toContain('2602');
    expect(aiRow!.textContent).toContain('2310-2');
    expect(aiRow!.textContent?.match(/解军/g)).toHaveLength(1);

    aiRow!.click();
    let sessionButtons: HTMLButtonElement[] = [];
    await vi.waitFor(() => {
      const switcherHead = rootEl!.querySelector('.schedule-inspector .overlap-switcher-head');
      expect(switcherHead?.textContent).toContain('上课安排 (3)');
      sessionButtons = Array.from(
        rootEl!.querySelectorAll('.schedule-inspector .overlap-item')
      ) as HTMLButtonElement[];
      expect(sessionButtons).toHaveLength(3);
    });
    expect(scheduleStore.selectedCourseId).toBe('ai_wed');

    sessionButtons[1].click();
    await nextTick();
    expect(scheduleStore.selectedCourseId).toBe('ai_fri_1');
  });

  it('merges same-course arrangements in weekView without overlap badge and shows session switcher', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);

    const authStore = useAuthStore();
    authStore.accounts = [
      {
        id: 'hnit:2023040128',
        school: 'hnit',
        account: '2023040128',
        sessionToken: 'tok_test',
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        encryptedCredential: 'xykcb-cred1.testkey.abc',
        user: null,
        lastActiveAt: Date.now(),
      },
    ];
    authStore.activeAccountId = 'hnit:2023040128';

    const schedule = makeSampleSchedule();
    schedule.courses = [
      {
        id: 'dotnet_1',
        termId: '2025-2026-2',
        courseCode: 'NET100',
        name: '.NET技术',
        teacher: '解军',
        location: '2603',
        weekday: 2,
        sections: [1, 2],
        weeks: [1, 2, 3],
      },
      {
        id: 'dotnet_2',
        termId: '2025-2026-2',
        courseCode: 'NET100',
        name: '.NET技术',
        teacher: '解军',
        location: '2605',
        weekday: 2,
        sections: [1, 2],
        weeks: [4, 5, 6],
      },
      {
        id: 'dotnet_3',
        termId: '2025-2026-2',
        courseCode: 'NET100',
        name: '.NET技术',
        teacher: '解军',
        location: '2607',
        weekday: 2,
        sections: [1, 2],
        weeks: [7, 8, 9],
      },
    ];

    const scheduleStore = useScheduleStore();
    scheduleStore.scheduleData = schedule;
    scheduleStore.selectedTermId = '2025-2026-2';
    scheduleStore.setView('weekView');
    scheduleStore.setWeek('all');

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);

    const app = createApp(ScheduleView);
    app.use(pinia);
    app.use(i18n);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await nextTick();
    await nextTick();

    const blocks = Array.from(rootEl.querySelectorAll('.course-block')) as HTMLButtonElement[];
    expect(blocks).toHaveLength(1);
    expect(blocks[0].querySelector('.course-overlap-badge')).toBeNull();

    blocks[0].click();
    await vi.waitFor(() => {
      const heads = Array.from(
        rootEl!.querySelectorAll('.schedule-inspector .overlap-switcher-head')
      ).map((el) => el.textContent?.trim());
      expect(heads).toEqual(['上课安排 (3)']);
    });

    const sessionButtons = Array.from(
      rootEl.querySelectorAll('.schedule-inspector .overlap-item')
    ) as HTMLButtonElement[];
    expect(sessionButtons).toHaveLength(3);
    expect(scheduleStore.selectedCourseId).toBe('dotnet_1');

    sessionButtons[1].click();
    await nextTick();
    expect(scheduleStore.selectedCourseId).toBe('dotnet_2');
  });

  function setupAuthAndMount(): {
    authStore: ReturnType<typeof useAuthStore>;
    scheduleStore: ReturnType<typeof useScheduleStore>;
    mountView: () => void;
  } {
    const pinia = createPinia();
    setActivePinia(pinia);

    const authStore = useAuthStore();
    authStore.accounts = [
      {
        id: 'hnit:2023040128',
        school: 'hnit',
        account: '2023040128',
        sessionToken: 'tok_test',
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        encryptedCredential: 'xykcb-cred1.testkey.abc',
        user: null,
        lastActiveAt: Date.now(),
      },
    ];
    authStore.activeAccountId = 'hnit:2023040128';

    const scheduleStore = useScheduleStore();

    const mountView = () => {
      rootEl = document.createElement('div');
      document.body.appendChild(rootEl);
      const app = createApp(ScheduleView);
      app.use(pinia);
      app.use(i18n);
      app.mount(rootEl);
      unmountApp = () => app.unmount();
    };

    return { authStore, scheduleStore, mountView };
  }

  it('shows view-matched skeleton and escalates to slow-network status on cold load', async () => {
    vi.useFakeTimers();
    vi.spyOn(endpoints, 'getSchedule').mockImplementation(
      () => new Promise<ScheduleResponse>(() => undefined)
    );

    const { scheduleStore, mountView } = setupAuthAndMount();
    mountView();
    await nextTick();
    await nextTick();

    expect(rootEl!.querySelector('.schedule-skeleton')).not.toBeNull();
    expect(rootEl!.querySelector('.schedule-sync-bar')).not.toBeNull();
    expect(rootEl!.querySelector('.sk-grid-wrap')).not.toBeNull();
    expect(rootEl!.querySelector('.sk-course-block')).toBeNull();
    expect(rootEl!.querySelector('.schedule-skeleton-pill')?.textContent?.trim()).toBe(
      '正在加载课表…'
    );

    const weekBtn = rootEl!.querySelectorAll('.schedule-select-btn')[2] as
      | HTMLButtonElement
      | undefined;
    const addBtn = rootEl!.querySelector('.schedule-add-btn') as HTMLButtonElement | null;
    expect(weekBtn?.disabled).toBe(true);
    expect(addBtn?.disabled).toBe(true);

    vi.advanceTimersByTime(3600);
    await nextTick();
    expect(rootEl!.querySelector('.schedule-skeleton-pill')?.textContent?.trim()).toBe(
      '网络较慢，正在努力获取课表…'
    );

    scheduleStore.setView('dayView');
    await nextTick();
    expect(rootEl!.querySelectorAll('.sk-day-row').length).toBeGreaterThan(0);

    scheduleStore.setView('semesterView');
    await nextTick();
    expect(rootEl!.querySelectorAll('.sk-semester-row').length).toBeGreaterThan(0);
  });

  it('shows term-switch skeleton instead of stale empty state when switching to an uncached term', async () => {
    vi.spyOn(endpoints, 'getSchedule').mockImplementation(
      () => new Promise<ScheduleResponse>(() => undefined)
    );

    const { scheduleStore, mountView } = setupAuthAndMount();
    const sample = makeSampleSchedule();
    sample.availableTerms = [
      { termId: '2025-2026-2', name: '2025-2026-2' },
      { termId: '2025-2026-1', name: '2025-2026-1' },
    ];
    scheduleStore.scheduleData = sample;
    scheduleStore.selectedTermId = '2025-2026-2';

    mountView();
    await nextTick();
    await nextTick();
    expect(rootEl!.textContent).toContain('操作系统原理');

    void scheduleStore.switchTerm('2025-2026-1');
    await nextTick();
    await nextTick();

    expect(rootEl!.querySelector('.schedule-skeleton')).not.toBeNull();
    expect(rootEl!.querySelector('.schedule-grid-wrap')).toBeNull();
    expect(rootEl!.querySelector('.schedule-skeleton-pill')?.textContent?.trim()).toBe(
      '正在切换学期…'
    );

    await scheduleStore.switchTerm('2025-2026-2');
    await nextTick();
    await nextTick();

    expect(rootEl!.querySelector('.schedule-skeleton')).toBeNull();
    expect(rootEl!.querySelector('.schedule-grid-wrap')).not.toBeNull();
    expect(rootEl!.textContent).toContain('操作系统原理');
  });

  it('keeps cached courses visible during background refresh and shows slow hint after threshold', async () => {
    vi.useFakeTimers();
    const { scheduleStore, mountView } = setupAuthAndMount();
    scheduleStore.scheduleData = makeSampleSchedule();
    scheduleStore.selectedTermId = '2025-2026-2';

    mountView();
    await nextTick();
    await nextTick();

    scheduleStore.loading = true;
    await nextTick();

    expect(rootEl!.querySelector('.schedule-skeleton')).toBeNull();
    expect(rootEl!.textContent).toContain('操作系统原理');
    expect(rootEl!.querySelector('.schedule-sync-bar')).not.toBeNull();
    expect(rootEl!.querySelector('.schedule-sync-hint')).toBeNull();

    vi.advanceTimersByTime(3600);
    await nextTick();
    expect(rootEl!.querySelector('.schedule-sync-hint')?.textContent?.trim()).toBe(
      '网络较慢，努力加载中，您可先查看本地数据'
    );

    scheduleStore.loading = false;
    scheduleStore.partnerLoading = true;
    await nextTick();
    expect(rootEl!.querySelector('.schedule-sync-bar')).not.toBeNull();
    expect(rootEl!.querySelector('.schedule-sync-hint')).not.toBeNull();

    scheduleStore.partnerLoading = false;
    await nextTick();
    vi.advanceTimersByTime(300);
    await nextTick();
    expect(rootEl!.querySelector('.schedule-sync-bar')).toBeNull();
    expect(rootEl!.querySelector('.schedule-sync-hint')).toBeNull();
  });

  it('shows error state with retry button without auto-retrying when cold load already failed', async () => {
    const getScheduleSpy = vi.spyOn(endpoints, 'getSchedule').mockImplementation(
      () => new Promise<ScheduleResponse>(() => undefined)
    );

    const { scheduleStore, mountView } = setupAuthAndMount();
    scheduleStore.scheduleData = null;
    scheduleStore.loading = false;
    scheduleStore.error = '请求超时';

    mountView();
    await nextTick();
    await nextTick();

    expect(getScheduleSpy).not.toHaveBeenCalled();
    expect(rootEl!.querySelector('.schedule-skeleton')).toBeNull();
    expect(rootEl!.textContent).toContain('请求超时');
    const retryBtn = rootEl!.querySelector('.state-block .pill-btn') as HTMLButtonElement | null;
    expect(retryBtn?.textContent?.trim()).toBe('重试');
  });

  it('pauses slow-network hint and sync bar while interactive reauth prompt is open', async () => {
    vi.useFakeTimers();
    const { authStore, scheduleStore, mountView } = setupAuthAndMount();
    scheduleStore.scheduleData = makeSampleSchedule();
    scheduleStore.selectedTermId = '2025-2026-2';

    mountView();
    await nextTick();
    await nextTick();

    // Opening reauth prompt while loading suppresses sync bar & slow-network hint
    scheduleStore.loading = true;
    authStore.reauthPrompt.open = true;
    await nextTick();
    expect(rootEl!.querySelector('.schedule-sync-bar')).toBeNull();

    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(rootEl!.querySelector('.schedule-sync-hint')).toBeNull();
    expect(rootEl!.querySelector('.schedule-sync-bar')).toBeNull();

    // Closing reauth prompt while still loading starts a fresh 3500ms timer
    authStore.reauthPrompt.open = false;
    await nextTick();
    expect(rootEl!.querySelector('.schedule-sync-bar')).not.toBeNull();
    expect(rootEl!.querySelector('.schedule-sync-hint')).toBeNull();

    vi.advanceTimersByTime(3600);
    await nextTick();
    expect(rootEl!.querySelector('.schedule-sync-hint')?.textContent?.trim()).toBe(
      '网络较慢，努力加载中，您可先查看本地数据'
    );

    // If reauth opens again after slow hint appeared, it clears immediately
    authStore.reauthPrompt.open = true;
    await nextTick();
    vi.advanceTimersByTime(300);
    await nextTick();
    expect(rootEl!.querySelector('.schedule-sync-bar')).toBeNull();
    expect(rootEl!.querySelector('.schedule-sync-hint')).toBeNull();
  });
});
