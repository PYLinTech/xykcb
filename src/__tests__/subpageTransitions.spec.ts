import { createPinia, setActivePinia } from 'pinia';
import { createApp, defineComponent, h, nextTick } from 'vue';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as endpoints from '@/api/endpoints';
import App from '@/App.vue';
import LocalAccountWizard from '@/components/local/LocalAccountWizard.vue';
import { i18n } from '@/i18n';
import * as credentialCrypto from '@/utils/credentialCrypto';
import FeaturesView from '@/views/FeaturesView.vue';
import LoginView from '@/views/LoginView.vue';
import MineView from '@/views/MineView.vue';

function stubPane(label: string) {
  return {
    __esModule: true,
    default: defineComponent({
      name: `Stub_${label}`,
      render: () => h('div', { class: `stub-pane stub-pane-${label}` }, label),
    }),
  };
}

vi.mock('@/components/features/DutyHelperPane.vue', () => stubPane('duty'));
vi.mock('@/components/features/CoupleSpacePanel.vue', () => stubPane('couple'));
vi.mock('@/components/features/GradesPanel.vue', () => stubPane('grades'));
vi.mock('@/components/features/SocialGradesPanel.vue', () => stubPane('social-grades'));
vi.mock('@/components/features/ExamsPanel.vue', () => stubPane('exams'));
vi.mock('@/components/features/TrainingPlanPanel.vue', () => stubPane('training-plan'));
vi.mock('@/components/features/TeachingProgressPanel.vue', () => stubPane('teaching-progress'));
vi.mock('@/components/features/AcademicWarningsPanel.vue', () => stubPane('academic-warnings'));
vi.mock('@/components/features/TextbooksPanel.vue', () => stubPane('textbooks'));
vi.mock('@/components/features/IdleClassroomsPanel.vue', () => stubPane('classrooms'));

vi.mock('@/components/mine/AppearancePane.vue', () => stubPane('appearance'));
vi.mock('@/components/mine/TimetableSettingsPane.vue', () => stubPane('schedule'));
vi.mock('@/components/mine/LanguagePane.vue', () => stubPane('language'));
vi.mock('@/components/mine/AccountsPane.vue', () => stubPane('accounts'));
vi.mock('@/components/mine/CachePane.vue', () => stubPane('cache'));
vi.mock('@/components/mine/AboutPane.vue', () => stubPane('about'));

vi.mock('@/components/ui/FrostedBackdrop.vue', () => stubPane('backdrop'));
vi.mock('@/components/ui/GlobalScrollbarOverlay.vue', () => stubPane('scrollbar'));
vi.mock('@/components/ui/ThemeTransitionOverlay.vue', () => stubPane('theme-overlay'));
vi.mock('@/components/ReauthDrawer.vue', () => stubPane('reauth'));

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

function setViewportWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', {
    value: width,
    configurable: true,
    writable: true,
  });
  window.dispatchEvent(new Event('resize'));
}

async function flushAsyncComponents(): Promise<void> {
  if (vi.isFakeTimers()) {
    await vi.advanceTimersByTimeAsync(10);
  } else {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await nextTick();
}

async function advanceOutInTransition(): Promise<void> {
  await vi.advanceTimersByTimeAsync(220);
  await nextTick();
  await vi.advanceTimersByTimeAsync(220);
  await flushAsyncComponents();
}

describe('features and mine subpage transitions', () => {
  const initialInnerWidth = window.innerWidth;
  let rootEl: HTMLElement | null = null;
  let styleEl: HTMLStyleElement | null = null;
  let unmountApp: (() => void) | null = null;

  beforeEach(() => {
    ensureLocalStorageMock();
    window.localStorage.clear();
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
  });

  afterEach(() => {
    vi.useRealTimers();
    unmountApp?.();
    unmountApp = null;
    rootEl?.remove();
    rootEl = null;
    styleEl?.remove();
    styleEl = null;
    setViewportWidth(initialInnerWidth);
    vi.restoreAllMocks();
  });

  async function mountWithRoutes(initialPath: string, width: number) {
    setViewportWidth(width);

    const StubOther = defineComponent({
      render: () => h('div', { class: 'stub-other' }, 'other'),
    });

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/schedule', name: 'schedule', component: StubOther },
        { path: '/features/:feature?', name: 'features', component: FeaturesView },
        { path: '/mine/:section?', name: 'mine', component: MineView },
      ],
    });
    await router.push(initialPath);
    await router.isReady();

    const pinia = createPinia();
    setActivePinia(pinia);

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);

    const app = createApp({ render: () => h(RouterView) });
    app.use(pinia);
    app.use(i18n);
    app.use(router);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await flushAsyncComponents();
    return { router, rootEl };
  }

  it('transitions FeaturesView home <-> subpage on narrow screens', async () => {
    const { router, rootEl } = await mountWithRoutes('/features', 390);
    expect(rootEl.querySelector('.features-responsive-wrap')).not.toBeNull();
    expect(rootEl.querySelector('.features-detail-pane')).toBeNull();

    vi.useFakeTimers();

    // Forward: /features -> /features/duty
    await router.push('/features/duty');
    await nextTick();
    expect(
      rootEl.querySelector('.features-responsive-wrap')?.classList.contains('tab-switch-next-leave-active')
    ).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.features-detail-pane')).not.toBeNull();
    expect(rootEl.querySelector('.stub-pane-duty')).not.toBeNull();

    // Backward: /features/duty -> /features
    await router.push('/features');
    await nextTick();
    expect(
      rootEl.querySelector('.features-detail-pane')?.classList.contains('tab-switch-prev-leave-active')
    ).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.features-responsive-wrap')).not.toBeNull();
  });

  it('transitions FeaturesView detail panes directionally on wide screens', async () => {
    const { router, rootEl } = await mountWithRoutes('/features/duty', 1280);
    const directorySide = rootEl.querySelector('.features-directory-side');
    expect(directorySide).not.toBeNull();
    expect(rootEl.querySelector('.stub-pane-duty')).not.toBeNull();

    vi.useFakeTimers();

    // Forward: duty -> grades
    await router.push('/features/grades');
    await nextTick();
    expect(
      rootEl.querySelector('.features-detail-pane')?.classList.contains('tab-switch-next-leave-active')
    ).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.stub-pane-grades')).not.toBeNull();
    expect(rootEl.querySelector('.features-directory-side')).toBe(directorySide);

    // Backward: grades -> couple
    await router.push('/features/couple');
    await nextTick();
    expect(
      rootEl.querySelector('.features-detail-pane')?.classList.contains('tab-switch-prev-leave-active')
    ).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.stub-pane-couple')).not.toBeNull();
  });

  it('keeps FeaturesView on subpage snapshot when route switches away from /features', async () => {
    setViewportWidth(390);
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/features/:feature?', name: 'features', component: FeaturesView },
        { path: '/mine', name: 'mine', component: defineComponent({ render: () => h('div') }) },
      ],
    });
    await router.push('/features/duty');
    await router.isReady();

    const pinia = createPinia();
    setActivePinia(pinia);
    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);

    const app = createApp({ render: () => h(FeaturesView) });
    app.use(pinia);
    app.use(i18n);
    app.use(router);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await nextTick();
    expect(rootEl.querySelector('.features-detail-pane')).not.toBeNull();

    await router.push('/mine');
    await nextTick();
    expect(rootEl.querySelector('.features-detail-pane')).not.toBeNull();
    expect(rootEl.querySelector('.features-responsive-wrap')).toBeNull();
  });

  it('transitions MineView home <-> subpage on narrow screens', async () => {
    const { router, rootEl } = await mountWithRoutes('/mine', 390);
    expect(rootEl.querySelector('.mine-shell')).not.toBeNull();
    expect(rootEl.querySelector('.mine-shell.is-subpage')).toBeNull();

    vi.useFakeTimers();

    // Forward: /mine -> /mine/appearance
    await router.push('/mine/appearance');
    await nextTick();
    expect(
      rootEl.querySelector('.mine-shell')?.classList.contains('tab-switch-next-leave-active')
    ).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.mine-shell.is-subpage')).not.toBeNull();
    expect(rootEl.querySelector('.stub-pane-appearance')).not.toBeNull();

    // Backward: /mine/appearance -> /mine
    await router.push('/mine');
    await nextTick();
    expect(
      rootEl.querySelector('.mine-shell.is-subpage')?.classList.contains('tab-switch-prev-leave-active')
    ).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.mine-shell')).not.toBeNull();
    expect(rootEl.querySelector('.mine-shell.is-subpage')).toBeNull();
  });

  it('transitions MineView detail panes directionally on wide screens while keeping shell static', async () => {
    const { router, rootEl } = await mountWithRoutes('/mine/appearance', 1280);
    const mineShell = rootEl.querySelector('.mine-shell');
    const mineHero = rootEl.querySelector('.mine-hero');
    expect(mineShell).not.toBeNull();
    expect(mineHero).not.toBeNull();
    expect(rootEl.querySelector('.stub-pane-appearance')).not.toBeNull();

    vi.useFakeTimers();

    // Forward: appearance -> about
    await router.push('/mine/about');
    await nextTick();
    expect(
      rootEl.querySelector('.mine-detail-pane')?.classList.contains('tab-switch-next-leave-active')
    ).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.stub-pane-about')).not.toBeNull();
    expect(rootEl.querySelector('.mine-shell')).toBe(mineShell);
    expect(rootEl.querySelector('.mine-hero')).toBe(mineHero);

    // Backward: about -> language
    await router.push('/mine/language');
    await nextTick();
    expect(
      rootEl.querySelector('.mine-detail-pane')?.classList.contains('tab-switch-prev-leave-active')
    ).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.stub-pane-language')).not.toBeNull();
  });

  it('keeps MineView on subpage snapshot when route switches away from /mine', async () => {
    setViewportWidth(390);
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/mine/:section?', name: 'mine', component: MineView },
        { path: '/schedule', name: 'schedule', component: defineComponent({ render: () => h('div') }) },
      ],
    });
    await router.push('/mine/about');
    await router.isReady();

    const pinia = createPinia();
    setActivePinia(pinia);
    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);

    const app = createApp({ render: () => h(MineView) });
    app.use(pinia);
    app.use(i18n);
    app.use(router);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await nextTick();
    expect(rootEl.querySelector('.mine-shell.is-subpage')).not.toBeNull();

    await router.push('/schedule');
    await nextTick();
    expect(rootEl.querySelector('.mine-shell.is-subpage')).not.toBeNull();
    expect(rootEl.querySelector('.mine-hero')).toBeNull();
  });

  it('transitions root /login <-> AppShell directionally and preserves leaving stage content', async () => {
    const StubLogin = defineComponent({
      render: () => h('div', { class: 'stub-login-stage' }, 'login'),
    });
    const StubSchedule = defineComponent({
      render: () => h('section', { class: 'view-panel stub-schedule-stage' }, 'schedule'),
    });

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/login', name: 'login', component: StubLogin },
        { path: '/schedule', name: 'schedule', component: StubSchedule },
        { path: '/mine/:section?', name: 'mine', component: MineView },
      ],
    });
    await router.push('/mine/accounts');
    await router.isReady();

    const pinia = createPinia();
    setActivePinia(pinia);

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);

    const app = createApp(App);
    app.use(pinia);
    app.use(i18n);
    app.use(router);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await nextTick();
    const appRoot = rootEl.querySelector('.app-root')!;
    const glassCanvas = rootEl.querySelector('.app-glass-canvas')!;
    expect(glassCanvas).not.toBeNull();
    expect(glassCanvas.classList.contains('is-full')).toBe(false);
    expect(appRoot.classList.contains('has-root-switched')).toBe(false);
    expect(rootEl.querySelector('#view-mine')).not.toBeNull();

    vi.useFakeTimers();

    // 1. /mine/accounts -> /login?mode=add (forward into add-account screen, freezing MineView mid-leave)
    await router.push({ path: '/login', query: { mode: 'add' } });
    await nextTick();
    expect(appRoot.classList.contains('has-root-switched')).toBe(true);
    expect(rootEl.querySelector('.app-glass-canvas')).toBe(glassCanvas);
    expect(glassCanvas.classList.contains('is-full')).toBe(true);
    expect(glassCanvas.classList.contains('tab-switch-next-leave-active')).toBe(false);
    expect(glassCanvas.classList.contains('tab-switch-next-enter-active')).toBe(false);
    const leavingShellStage = rootEl.querySelector('.app-stage');
    expect(leavingShellStage?.classList.contains('tab-switch-next-leave-active')).toBe(true);
    expect(leavingShellStage?.querySelector('#view-mine')).not.toBeNull();
    expect(leavingShellStage?.querySelector('.stub-login-stage')).toBeNull();
    await advanceOutInTransition();
    expect(rootEl.querySelector('.stub-login-stage')).not.toBeNull();

    // 2. /login?mode=add -> /mine/accounts (back from add-account screen)
    await router.push('/mine/accounts');
    await nextTick();
    expect(rootEl.querySelector('.app-glass-canvas')).toBe(glassCanvas);
    expect(glassCanvas.classList.contains('is-full')).toBe(false);
    expect(glassCanvas.classList.contains('tab-switch-prev-leave-active')).toBe(false);
    const leavingLoginBackStage = rootEl.querySelector('.app-stage');
    expect(leavingLoginBackStage?.classList.contains('tab-switch-prev-leave-active')).toBe(true);
    expect(leavingLoginBackStage?.querySelector('.stub-login-stage')).not.toBeNull();
    await advanceOutInTransition();
    expect(rootEl.querySelector('#view-mine')).not.toBeNull();

    // 3. /mine/accounts -> /login (full sign-out steps backward)
    await router.push('/login');
    await nextTick();
    expect(rootEl.querySelector('.app-glass-canvas')).toBe(glassCanvas);
    expect(glassCanvas.classList.contains('is-full')).toBe(true);
    expect(rootEl.querySelector('.app-stage')?.classList.contains('tab-switch-prev-leave-active')).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.stub-login-stage')).not.toBeNull();

    // 4. /login -> /schedule (login completes into schedule forward)
    await router.push('/schedule');
    await nextTick();
    expect(rootEl.querySelector('.app-glass-canvas')).toBe(glassCanvas);
    expect(glassCanvas.classList.contains('is-full')).toBe(false);
    expect(glassCanvas.classList.contains('tab-switch-next-enter-active')).toBe(false);
    expect(rootEl.querySelector('.app-stage')?.classList.contains('tab-switch-next-leave-active')).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.stub-schedule-stage')).not.toBeNull();
  });

  it('transitions LoginView in-page between login form and local account wizard', async () => {
    vi.spyOn(endpoints, 'getSchools').mockResolvedValue({ schools: [] });
    vi.spyOn(endpoints, 'getCaptcha').mockResolvedValue({
      challengeToken: 'tok',
      imageDataUrl: 'data:image/png;base64,',
      expiresAt: Math.floor(Date.now() / 1000) + 60,
    });
    vi.spyOn(credentialCrypto, 'prefetchAuthPublicKey').mockResolvedValue(undefined);

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/login', name: 'login', component: LoginView }],
    });
    await router.push('/login');
    await router.isReady();

    const pinia = createPinia();
    setActivePinia(pinia);

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);

    const app = createApp(LoginView);
    app.use(pinia);
    app.use(i18n);
    app.use(router);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await nextTick();
    const showcase = rootEl.querySelector('.login-showcase');
    expect(showcase).not.toBeNull();
    expect(rootEl.querySelector('.login-form')).not.toBeNull();

    vi.useFakeTimers();

    // Forward: login form -> local wizard
    const localBtn = rootEl.querySelector('.local-entry-btn') as HTMLButtonElement;
    localBtn.click();
    await nextTick();
    expect(rootEl.querySelector('.login-form')?.classList.contains('tab-switch-next-leave-active')).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.local-wizard')).not.toBeNull();
    expect(rootEl.querySelector('.login-showcase')).toBe(showcase);

    // Backward: back from local wizard step 1 -> login form
    const backBtn = rootEl.querySelector('.wizard-secondary-btn') as HTMLButtonElement;
    backBtn.click();
    await nextTick();
    expect(rootEl.querySelector('.local-wizard')?.classList.contains('tab-switch-prev-leave-active')).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.login-form')).not.toBeNull();
  });

  it('transitions LocalAccountWizard steps directionally', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);

    const app = createApp(LocalAccountWizard);
    app.use(pinia);
    app.use(i18n);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await nextTick();
    const input = rootEl.querySelector('.local-profile-form input') as HTMLInputElement;
    input.value = '本地课表';
    input.dispatchEvent(new Event('input'));
    await nextTick();

    vi.useFakeTimers();

    // Step 1 -> Step 2 (forward)
    const nextBtn = rootEl.querySelector('.wizard-primary-btn') as HTMLButtonElement;
    nextBtn.click();
    await nextTick();
    expect(
      rootEl.querySelector('.local-profile-form')?.classList.contains('tab-switch-next-leave-active')
    ).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.local-term-basic-form')).not.toBeNull();

    // Step 2 -> Step 1 (backward)
    const prevBtn = rootEl.querySelector('.wizard-secondary-btn') as HTMLButtonElement;
    prevBtn.click();
    await nextTick();
    expect(
      rootEl.querySelector('.local-term-basic-form')?.classList.contains('tab-switch-prev-leave-active')
    ).toBe(true);
    await advanceOutInTransition();
    expect(rootEl.querySelector('.local-profile-form')).not.toBeNull();
  });
});
