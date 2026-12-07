import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BlurGradientBg } from 'color4bg';
import { createPinia, setActivePinia } from 'pinia';
import { createApp, defineComponent, h, nextTick, ref } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScheduleResponse } from '@/api/types';
import FrostedBackdrop from '@/components/ui/FrostedBackdrop.vue';
import ThemeTransitionOverlay from '@/components/ui/ThemeTransitionOverlay.vue';
import { pauseBackdropTemporarily, resetBackdropPauseForTest } from '@/composables/useAnimationPause';
import { useModalScrim } from '@/composables/useModalScrim';
import { useToast } from '@/composables/useToast';
import { ensureLocaleLoaded, i18n, isLocaleLoaded } from '@/i18n';
import AppShell from '@/layouts/AppShell.vue';
import {
  GUEST_SCOPE,
  getWallpaperStorageKey,
  readAccountSection,
  type ScheduleBootSnapshot,
  writeAccountSection,
} from '@/platform/localDataStore';
import * as endpoints from '@/api/endpoints';
import { useAuthStore } from '@/stores/auth';
import { useScheduleStore } from '@/stores/schedule';
import { useSettingsStore } from '@/stores/settings';

vi.mock('color4bg', () => {
  class MockBlurGradientBg {
    static onConstruct: ((inst: MockBlurGradientBg) => void) | undefined;
    loop = true;
    gl = null;
    rttProgram = { uniforms: { u_time: { value: 0 } } };
    _update?: () => void;
    update = vi.fn();
    colors = vi.fn();
    resize = vi.fn();
    destroy = vi.fn();
    constructor() {
      MockBlurGradientBg.onConstruct?.(this);
    }
  }
  return { BlurGradientBg: MockBlurGradientBg };
});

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
    availableTerms: [{ termId: '2025-2026-2', name: '2025-2026 第二学期' }],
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
        id: 'c1',
        termId: '2025-2026-2',
        name: '线性代数',
        teacher: '王老师',
        location: '教A201',
        weekday: 1,
        sections: [1, 2],
        weeks: [1, 2, 3],
      },
    ],
    unscheduledCourses: [],
  };
}

describe('boot optimization suite', () => {
  let rootEl: HTMLElement | null = null;
  let styleEl: HTMLStyleElement | null = null;
  let unmountApp: (() => void) | null = null;

  beforeEach(() => {
    ensureLocalStorageMock();
    window.localStorage.clear();
  });

  afterEach(() => {
    (BlurGradientBg as unknown as { onConstruct?: unknown }).onConstruct = undefined;
    resetBackdropPauseForTest();
    useToast().toasts.value = [];
    vi.useRealTimers();
    unmountApp?.();
    unmountApp = null;
    rootEl?.remove();
    rootEl = null;
    styleEl?.remove();
    styleEl = null;
    vi.restoreAllMocks();
  });

  it('persists compact bootSnapshot respecting settings and clears it on clearLocalSchedule', async () => {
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

    const settingsStore = useSettingsStore();
    settingsStore.loadForAccount('hnit:2023040128');
    settingsStore.setShowWeekend(false);
    settingsStore.setLargeSection(true);

    const scheduleStore = useScheduleStore();
    scheduleStore.scheduleData = makeSampleSchedule();
    scheduleStore.selectedTermId = '2025-2026-2';
    await nextTick();

    const snap = readAccountSection<ScheduleBootSnapshot | null>(
      'hnit:2023040128',
      'bootSnapshot',
      null
    );
    expect(snap).not.toBeNull();
    expect(snap!.v).toBe(1);
    expect(snap!.termName).toBe('2025-2026 第二学期');
    expect(snap!.showWeekend).toBe(false);
    expect(snap!.largeSection).toBe(true);
    expect(snap!.rows.length).toBe(2);
    expect(snap!.courses).toHaveLength(1);
    expect(snap!.courses[0]!.n).toBe('线性代数');
    expect(snap!.courses[0]!.l).toBe('教A201');

    scheduleStore.clearLocalSchedule();
    await nextTick();
    expect(readAccountSection('hnit:2023040128', 'bootSnapshot', null)).toBeNull();
  });

  it('reveals FrostedBackdrop gradient canvas smoothly after two animation frames', async () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 800,
      height: 600,
      top: 0,
      left: 0,
      bottom: 600,
      right: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const pinia = createPinia();
    setActivePinia(pinia);

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);

    const app = createApp(FrostedBackdrop);
    app.use(pinia);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await nextTick();
    const backdrop = rootEl.querySelector('.frosted-backdrop');
    expect(backdrop).not.toBeNull();
    expect(backdrop!.classList.contains('is-ready')).toBe(false);

    // Run 2 RAF ticks scheduled after BlurGradientBg initialization
    const first = rafQueue.shift();
    expect(first).toBeTypeOf('function');
    first?.(16);
    const second = rafQueue.shift();
    expect(second).toBeTypeOf('function');
    second?.(32);

    await nextTick();
    expect(backdrop!.classList.contains('is-ready')).toBe(true);
  });

  it('lazy-loads English locale messages and applies them via settingsStore', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);

    await ensureLocaleLoaded('en');
    expect(isLocaleLoaded('en')).toBe(true);

    const settingsStore = useSettingsStore();
    settingsStore.setLanguage('en');
    await nextTick();
    expect(i18n.global.locale.value).toBe('en');
    expect(i18n.global.t('schedule.viewWeek')).toBe('Week');

    settingsStore.setLanguage('zh-cn');
    await nextTick();
    expect(i18n.global.locale.value).toBe('zh-cn');
  });

  it('switches tabbar selection immediately on click while a slow lazy route loads, and supports rapid cancel back', async () => {
    i18n.global.locale.value = 'zh-cn';

    async function flushMicrotasks(count = 30): Promise<void> {
      for (let i = 0; i < count; i++) {
        await Promise.resolve();
      }
      await nextTick();
    }

    let resolveFeatures!: (comp: ReturnType<typeof defineComponent>) => void;
    let resolveMine!: (comp: ReturnType<typeof defineComponent>) => void;
    const StubSchedule = defineComponent({ render: () => h('div', { class: 'stub-schedule' }, 'schedule') });
    const StubFeatures = defineComponent({ render: () => h('div', { class: 'stub-features' }, 'features') });
    const StubMine = defineComponent({ render: () => h('div', { class: 'stub-mine' }, 'mine') });

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/schedule', name: 'schedule', component: StubSchedule },
        {
          path: '/features',
          name: 'features',
          component: () =>
            new Promise((resolve) => {
              resolveFeatures = resolve as typeof resolveFeatures;
            }),
        },
        {
          path: '/mine',
          name: 'mine',
          component: () =>
            new Promise((resolve) => {
              resolveMine = resolve as typeof resolveMine;
            }),
        },
      ],
    });
    await router.push('/schedule');
    await router.isReady();

    const pinia = createPinia();
    setActivePinia(pinia);

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);

    const Host = defineComponent({
      render: () => h(AppShell),
    });
    const app = createApp(Host);
    app.use(pinia);
    app.use(i18n);
    app.use(router);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await vi.waitFor(() => {
      expect(rootEl!.querySelector('.vlg-click-zone[aria-label="功能"]')).not.toBeNull();
    });

    vi.useFakeTimers();

    const scheduleBtn = rootEl.querySelector('.vlg-click-zone[aria-label="课表"]') as HTMLButtonElement;
    const featuresBtn = rootEl.querySelector('.vlg-click-zone[aria-label="功能"]') as HTMLButtonElement;
    const mineBtn = rootEl.querySelector('.vlg-click-zone[aria-label="我的"]') as HTMLButtonElement;
    expect(scheduleBtn.getAttribute('aria-current')).toBe('page');
    expect(featuresBtn.getAttribute('aria-current')).toBeNull();

    // 1. Click 功能 before lazy route resolves -> tabbar switches immediately without top bar
    featuresBtn.click();
    await flushMicrotasks();

    expect(resolveFeatures).toBeTypeOf('function');
    expect(featuresBtn.getAttribute('aria-current')).toBe('page');
    expect(scheduleBtn.getAttribute('aria-current')).toBeNull();
    expect(router.currentRoute.value.path).toBe('/schedule');
    expect(rootEl.querySelector('.route-switch-bar')).toBeNull();
    expect(rootEl.querySelector('.route-switch-mask')).toBeNull();

    // 2. After 160ms delay, clean full-page loading mask renders without top page-header
    vi.advanceTimersByTime(180);
    await nextTick();
    const mask = rootEl.querySelector('.route-switch-mask');
    expect(mask).not.toBeNull();
    expect(mask!.querySelector('.page-header')).toBeNull();
    expect(mask!.textContent?.trim()).toBe('加载中…');
    expect(rootEl.querySelector('.app-views')?.classList.contains('is-route-loading')).toBe(true);
    expect(rootEl.querySelector('.app-views-content')?.getAttribute('aria-hidden')).toBe('true');

    // Keep route-switch-mask transparent without var(--bar-bg) or duplicate backdrop-filter
    const appShellSource = readFileSync(resolve(process.cwd(), 'src/layouts/AppShell.vue'), 'utf8');
    const maskCssMatch = appShellSource.match(/\.route-switch-mask\s*\{[\s\S]*?\}/);
    expect(maskCssMatch).not.toBeNull();
    expect(maskCssMatch![0]).toContain('background: transparent;');
    expect(maskCssMatch![0]).not.toContain('var(--bar-bg)');
    expect(maskCssMatch![0]).not.toContain('backdrop-filter');

    // 3. Resolve /features chunk -> commits route and clears loading mask
    resolveFeatures(StubFeatures);
    await flushMicrotasks();
    expect(router.currentRoute.value.path).toBe('/features');
    vi.advanceTimersByTime(250);
    await nextTick();
    expect(rootEl.querySelector('.stub-features')?.textContent).toBe('features');
    expect(rootEl.querySelector('.route-switch-mask')).toBeNull();
    expect(rootEl.querySelector('.app-views')?.classList.contains('is-route-loading')).toBe(false);
    expect(rootEl.querySelector('.app-views-content')?.getAttribute('aria-hidden')).toBeNull();

    // 4. Switch to 课表 (sync), then click 我的 and rapidly cancel back to 课表
    scheduleBtn.click();
    await flushMicrotasks();
    expect(router.currentRoute.value.path).toBe('/schedule');

    mineBtn.click();
    await flushMicrotasks();
    expect(mineBtn.getAttribute('aria-current')).toBe('page');
    expect(rootEl.querySelector('.route-switch-bar')).toBeNull();

    scheduleBtn.click();
    await flushMicrotasks();
    expect(scheduleBtn.getAttribute('aria-current')).toBe('page');
    vi.advanceTimersByTime(250);
    await nextTick();
    expect(rootEl.querySelector('.route-switch-mask')).toBeNull();

    resolveMine?.(StubMine);
    await flushMicrotasks();
    expect(router.currentRoute.value.path).toBe('/schedule');
  });

  it('applies directional out-in tab transitions between primary tabs without replaying on sub-routes', async () => {
    i18n.global.locale.value = 'zh-cn';

    styleEl = document.createElement('style');
    styleEl.textContent = `
      .tab-switch-next-enter-active,
      .tab-switch-next-leave-active,
      .tab-switch-prev-enter-active,
      .tab-switch-prev-leave-active {
        transition: opacity 0.18s ease, transform 0.18s ease;
      }
    `;
    document.head.appendChild(styleEl);

    let featuresMounts = 0;
    const StubSchedule = defineComponent({
      render: () => h('section', { class: 'view-panel stub-schedule' }, 'schedule'),
    });
    const StubFeatures = defineComponent({
      mounted() {
        featuresMounts += 1;
      },
      render: () => h('section', { class: 'view-panel stub-features' }, 'features'),
    });
    const StubMine = defineComponent({
      render: () => h('section', { class: 'view-panel stub-mine' }, 'mine'),
    });

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/schedule', name: 'schedule', component: StubSchedule },
        { path: '/features/:feature?', name: 'features', component: StubFeatures },
        { path: '/mine/:section?', name: 'mine', component: StubMine },
      ],
    });
    await router.push('/schedule');
    await router.isReady();

    const pinia = createPinia();
    setActivePinia(pinia);

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);

    const app = createApp({ render: () => h(AppShell) });
    app.use(pinia);
    app.use(i18n);
    app.use(router);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await nextTick();
    const appViews = rootEl.querySelector('.app-views')!;
    expect(appViews).not.toBeNull();
    expect(appViews.classList.contains('has-tab-switched')).toBe(false);
    expect(rootEl.querySelector('.stub-schedule')).not.toBeNull();

    vi.useFakeTimers();

    // Forward: /schedule -> /features
    await router.push('/features');
    await nextTick();
    expect(appViews.classList.contains('has-tab-switched')).toBe(true);
    expect(rootEl.querySelector('.stub-schedule')?.classList.contains('tab-switch-next-leave-active')).toBe(true);
    vi.advanceTimersByTime(220);
    await nextTick();
    vi.advanceTimersByTime(220);
    await nextTick();
    const featuresEl = rootEl.querySelector('.stub-features');
    expect(featuresEl).not.toBeNull();
    expect(featuresMounts).toBe(1);

    // Same primary tab sub-route: /features -> /features/duty should NOT unmount/remount
    await router.push('/features/duty');
    await nextTick();
    expect(rootEl.querySelector('.stub-features')).toBe(featuresEl);
    expect(rootEl.querySelector('.stub-features')?.classList.contains('tab-switch-next-leave-active')).toBe(false);
    expect(featuresMounts).toBe(1);

    // Forward: /features/duty -> /mine
    await router.push('/mine');
    await nextTick();
    expect(rootEl.querySelector('.stub-features')?.classList.contains('tab-switch-next-leave-active')).toBe(true);
    vi.advanceTimersByTime(220);
    await nextTick();
    vi.advanceTimersByTime(220);
    await nextTick();
    expect(rootEl.querySelector('.stub-mine')).not.toBeNull();

    // Backward: /mine -> /schedule
    await router.push('/schedule');
    await nextTick();
    expect(rootEl.querySelector('.stub-mine')?.classList.contains('tab-switch-prev-leave-active')).toBe(true);
    vi.advanceTimersByTime(220);
    await nextTick();
    vi.advanceTimersByTime(220);
    await nextTick();
    expect(rootEl.querySelector('.stub-schedule')).not.toBeNull();
  });

  it('starts overlay immediately on toggle, enforces min duration and completion gate, and handles failures with 10s timeout + toast', async () => {
    vi.useFakeTimers();

    const pinia = createPinia();
    setActivePinia(pinia);

    const toast = useToast();
    const settingsStore = useSettingsStore();
    i18n.global.locale.value = 'zh-cn';
    settingsStore.loadForAccount('__guest__');
    if (settingsStore.resolvedTheme !== 'light') {
      settingsStore.theme = 'light';
      settingsStore.loadForAccount('__guest__');
    }
    expect(settingsStore.appliedTheme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);
    const app = createApp(ThemeTransitionOverlay);
    app.use(pinia);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    // 1. Slow switch task (takes 2500ms > 1000ms min duration < 10_000ms timeout)
    let resolveSlowTask: (() => void) | null = null;
    const unregisterSlow = settingsStore.registerThemeSwitchTask(
      () =>
        new Promise<void>((resolve) => {
          resolveSlowTask = resolve;
        })
    );

    settingsStore.setTheme('dark');
    expect(settingsStore.theme).toBe('dark');
    expect(settingsStore.resolvedTheme).toBe('dark');
    expect(settingsStore.themeTransition.active).toBe(true);
    expect(settingsStore.themeTransition.closing).toBe(false);
    // Overlay covers first before flipping DOM theme
    expect(settingsStore.appliedTheme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');

    await nextTick();
    expect(document.body.querySelector('.theme-transition-veil.is-closing')).toBeNull();

    // At +300ms (past 180ms cover delay), theme has flipped and slow task is running
    await vi.advanceTimersByTimeAsync(300);
    expect(settingsStore.appliedTheme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(resolveSlowTask).not.toBeNull();
    expect(settingsStore.themeTransition.active).toBe(true);
    expect(settingsStore.themeTransition.closing).toBe(false);

    // At +1500ms (past 1000ms min duration), overlay MUST remain active because switch is not done yet
    await vi.advanceTimersByTimeAsync(1200);
    expect(settingsStore.themeTransition.active).toBe(true);
    expect(settingsStore.themeTransition.closing).toBe(false);
    expect(document.body.querySelector('.theme-transition-veil.is-closing')).toBeNull();

    // Complete slow task at +2500ms -> enters closing phase then stops after 240ms exit fade
    resolveSlowTask!();
    await vi.advanceTimersByTimeAsync(120);
    expect(settingsStore.themeTransition.closing).toBe(true);
    expect(document.body.querySelector('.theme-transition-veil.is-closing')).not.toBeNull();

    await vi.advanceTimersByTimeAsync(260);
    expect(settingsStore.themeTransition.active).toBe(false);
    expect(settingsStore.themeTransition.closing).toBe(false);
    expect(toast.toasts.value).toHaveLength(0);
    unregisterSlow();

    // 2. Fast switch (done at ~220ms) MUST stay covered until 1000ms minimum duration elapses
    settingsStore.setTheme('light');
    expect(settingsStore.themeTransition.active).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(settingsStore.appliedTheme).toBe('light');
    expect(settingsStore.themeTransition.active).toBe(true);
    expect(settingsStore.themeTransition.closing).toBe(false);

    await vi.advanceTimersByTimeAsync(550);
    expect(settingsStore.themeTransition.closing).toBe(true);
    await vi.advanceTimersByTimeAsync(260);
    expect(settingsStore.themeTransition.active).toBe(false);

    // 3. Failure via rejected task rolls back theme & shows toast after minimum duration
    const unregisterFail = settingsStore.registerThemeSwitchTask(() => Promise.reject(new Error('boom')));
    settingsStore.setTheme('dark');
    await vi.advanceTimersByTimeAsync(300);
    expect(settingsStore.theme).toBe('light');
    expect(settingsStore.appliedTheme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(settingsStore.themeTransition.active).toBe(true);

    await vi.advanceTimersByTimeAsync(1000);
    expect(settingsStore.themeTransition.active).toBe(false);
    expect(toast.toasts.value[0]?.tone).toBe('error');
    expect(toast.toasts.value[0]?.message).toBe('切换深浅色失败，请重试');
    toast.toasts.value = [];
    unregisterFail();

    // 4. Hanging task hits fixed 10_000ms timeout, rolls back & shows toast
    const unregisterHang = settingsStore.registerThemeSwitchTask(() => new Promise<void>(() => undefined));
    settingsStore.setTheme('dark');
    await vi.advanceTimersByTimeAsync(9800);
    expect(settingsStore.themeTransition.active).toBe(true);
    expect(settingsStore.themeTransition.closing).toBe(false);

    await vi.advanceTimersByTimeAsync(500);
    expect(settingsStore.themeTransition.active).toBe(false);
    expect(settingsStore.theme).toBe('light');
    expect(settingsStore.appliedTheme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(toast.toasts.value[0]?.tone).toBe('error');
    expect(toast.toasts.value[0]?.message).toBe('切换深浅色失败，请重试');
    unregisterHang();
  });

  it('throttles FrostedBackdrop WebGL draws and pauses cleanly during transitions, modals, and theme veil', async () => {
    vi.useFakeTimers();

    const drawSpy = vi.fn();
    const MockBgClass = BlurGradientBg as unknown as {
      onConstruct?: (inst: { _update?: () => void }) => void;
    };
    MockBgClass.onConstruct = (inst) => {
      const origUpdate = () => {
        drawSpy();
        window.requestAnimationFrame(() => inst._update?.());
      };
      inst._update = origUpdate;
      window.requestAnimationFrame(origUpdate);
    };

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 800,
      height: 600,
      top: 0,
      left: 0,
      bottom: 600,
      right: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const pinia = createPinia();
    setActivePinia(pinia);
    const settingsStore = useSettingsStore();
    settingsStore.loadForAccount('__guest__');

    const modalOpen = ref(false);
    const Host = defineComponent({
      setup() {
        useModalScrim(() => modalOpen.value, () => 95);
        return () => h(FrostedBackdrop);
      },
    });

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);
    const app = createApp(Host);
    app.use(pinia);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await nextTick();
    // Advance 500ms -> ~10 draws (20fps throttled instead of 31 draws at 60fps)
    await vi.advanceTimersByTimeAsync(500);
    const drawsAfter500ms = drawSpy.mock.calls.length;
    expect(drawsAfter500ms).toBeGreaterThanOrEqual(4);
    expect(drawsAfter500ms).toBeLessThanOrEqual(12);

    // Pause via temporary transition coordinator -> 0 further draws once trailing frame settles
    pauseBackdropTemporarily(300);
    await nextTick();
    await vi.advanceTimersByTimeAsync(50);
    const frozenAfterPause = drawSpy.mock.calls.length;
    await vi.advanceTimersByTimeAsync(200);
    expect(drawSpy.mock.calls.length).toBe(frozenAfterPause);

    // After 300ms pause expires -> resumes drawing
    await vi.advanceTimersByTimeAsync(150);
    expect(drawSpy.mock.calls.length).toBeGreaterThan(frozenAfterPause);

    // Modal scrim active -> pauses drawing completely
    modalOpen.value = true;
    await nextTick();
    await vi.advanceTimersByTimeAsync(50);
    const frozenInModal = drawSpy.mock.calls.length;
    await vi.advanceTimersByTimeAsync(300);
    expect(drawSpy.mock.calls.length).toBe(frozenInModal);

    // Color/theme change while paused -> draws at most 1 refresh frame, then stays paused
    settingsStore.setColor('iceBlue');
    await nextTick();
    await vi.advanceTimersByTimeAsync(100);
    expect(drawSpy.mock.calls.length).toBeLessThanOrEqual(frozenInModal + 1);
    const afterColorRefresh = drawSpy.mock.calls.length;
    await vi.advanceTimersByTimeAsync(250);
    expect(drawSpy.mock.calls.length).toBe(afterColorRefresh);
  });

  it('flushes offscreen RTT target before rendering main scene during theme switch before overlay fades', async () => {
    vi.useFakeTimers();

    const renderOrder: string[] = [];
    const rttToken = { id: 'rtt' };
    const MockBgClass = BlurGradientBg as unknown as {
      onConstruct?: (inst: Record<string, unknown>) => void;
    };
    MockBgClass.onConstruct = (inst) => {
      inst.isRenderTarget = true;
      inst.rttPlane = { id: 'plane' };
      inst.rttCamera = { id: 'cam' };
      inst.rtt = rttToken;
      inst.gl = { clearColor: vi.fn(), flush: vi.fn() };
      inst.renderer = {
        render: vi.fn((opts: { target?: unknown }) => {
          renderOrder.push(opts?.target === rttToken ? 'rtt' : 'main-scene');
        }),
      };
      inst._update = () => {
        window.requestAnimationFrame(() => (inst._update as (() => void) | undefined)?.());
        (inst.renderer as { render: (o: { target?: unknown }) => void }).render({});
        (inst.renderer as { render: (o: { target?: unknown }) => void }).render({ target: rttToken });
      };
      window.requestAnimationFrame(() => (inst._update as (() => void) | undefined)?.());
    };

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 800,
      height: 600,
      top: 0,
      left: 0,
      bottom: 600,
      right: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const pinia = createPinia();
    setActivePinia(pinia);
    const settingsStore = useSettingsStore();
    settingsStore.loadForAccount('__guest__');
    if (settingsStore.resolvedTheme !== 'light') {
      settingsStore.theme = 'light';
      settingsStore.loadForAccount('__guest__');
    }

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);
    const app = createApp(FrostedBackdrop);
    app.use(pinia);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await nextTick();
    await vi.advanceTimersByTimeAsync(120);
    renderOrder.length = 0;

    settingsStore.setTheme('dark');
    expect(settingsStore.themeTransition.active).toBe(true);
    expect(settingsStore.themeTransition.closing).toBe(false);

    // At +320ms (while veil still covers screen and closing is false),
    // FrostedBackdrop must have flushed 'rtt' FIRST and then drawn 'main-scene'
    await vi.advanceTimersByTimeAsync(320);
    expect(settingsStore.themeTransition.active).toBe(true);
    expect(settingsStore.themeTransition.closing).toBe(false);
    expect(renderOrder.slice(0, 2)).toEqual(['rtt', 'main-scene']);

    await vi.advanceTimersByTimeAsync(1000);
    expect(settingsStore.themeTransition.active).toBe(false);
  });

  it('keeps boot-handoff scoped to #view-schedule without restarting initial fade-in animations', () => {
    const baseCss = readFileSync(resolve(process.cwd(), 'src/styles/base.css'), 'utf8');
    const handoffMatch = baseCss.match(/html\.boot-handoff[\s\S]*?\}/);
    expect(handoffMatch).not.toBeNull();
    expect(handoffMatch![0]).toContain('#view-schedule');
    expect(handoffMatch![0]).toContain('#view-schedule .ui-fade-in');
    expect(handoffMatch![0]).toContain('animation: none !important;');
    expect(handoffMatch![0]).not.toContain('0.01ms');

    const mainSource = readFileSync(resolve(process.cwd(), 'src/main.ts'), 'utf8');
    expect(mainSource).toContain("document.documentElement.classList.add('boot-handoff')");
    expect(mainSource).not.toContain("classList.remove('boot-handoff')");
    expect(mainSource).toContain("import('@/components/schedule/DayListView.vue')");
    expect(mainSource).toContain("import('@/components/schedule/SemesterListView.vue')");
  });

  it('synchronously hydrates enabled wallpaper on startup and skips reading when disabled', () => {
    const wpUrl = 'data:image/png;base64,SYNCWALLPAPER';
    writeAccountSection(GUEST_SCOPE, 'settings', { wallpaperEnabled: true });
    writeAccountSection(GUEST_SCOPE, 'wallpaper', wpUrl);

    setActivePinia(createPinia());
    const enabledStore = useSettingsStore();
    expect(enabledStore.wallpaperUrl).toBe(wpUrl);
    expect(enabledStore.isWallpaperActive).toBe(true);

    // Disabled wallpaper skips reading storage until ensureWallpaperHydrated()
    writeAccountSection(GUEST_SCOPE, 'settings', { wallpaperEnabled: false });
    setActivePinia(createPinia());
    const getSpy = vi.spyOn(Storage.prototype, 'getItem');
    const disabledStore = useSettingsStore();
    disabledStore.init();
    expect(disabledStore.wallpaperUrl).toBe('');
    expect(getSpy.mock.calls.some(([k]) => k === getWallpaperStorageKey(GUEST_SCOPE))).toBe(false);

    disabledStore.ensureWallpaperHydrated();
    expect(disabledStore.wallpaperUrl).toBe(wpUrl);
  });

  it('throttles rapid bootSnapshot writes and avoids replacing scheduleData on identical silent refresh', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T06:00:00Z'));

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
    const initial = makeSampleSchedule();
    scheduleStore.scheduleData = initial;
    await nextTick();

    const setSpy = vi.spyOn(Storage.prototype, 'setItem');
    // Rapidly scrub selectedWeek multiple times within 250ms throttle window
    scheduleStore.setWeek(2);
    await nextTick();
    scheduleStore.setWeek(3);
    await nextTick();
    scheduleStore.setWeek(4);
    await nextTick();

    const immediateWrites = setSpy.mock.calls.filter(([k]) => k === 'xykcb:account:hnit:2023040128').length;
    expect(immediateWrites).toBeLessThanOrEqual(1);

    await vi.advanceTimersByTimeAsync(260);
    const snap = readAccountSection<ScheduleBootSnapshot | null>(
      'hnit:2023040128',
      'bootSnapshot',
      null
    );
    expect(snap?.selectedWeek).toBe(4);

    // Silent refresh with identical payload preserves scheduleData object reference
    const prevRef = scheduleStore.scheduleData;
    const getScheduleSpy = vi.spyOn(endpoints, 'getSchedule').mockResolvedValue(makeSampleSchedule());
    await scheduleStore.refresh({ scope: 'all' });
    expect(getScheduleSpy).toHaveBeenCalledTimes(1);
    expect(scheduleStore.scheduleData).toBe(prevRef);
  });
});
