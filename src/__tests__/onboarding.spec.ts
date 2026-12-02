import { createPinia, setActivePinia } from 'pinia';
import { createApp, defineComponent, h, nextTick } from 'vue';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { i18n } from '@/i18n';
import {
  CURRENT_LEGAL_POLICY_VERSION,
  hasCompletedOnboarding,
  markOnboardingCompleted,
  resetOnboardingState,
} from '@/platform/onboardingState';
import { useAuthStore } from '@/stores/auth';
import OnboardingView from '@/views/OnboardingView.vue';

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

async function flushUi(ticks = 12): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    await Promise.resolve();
    await nextTick();
    await new Promise((r) => setTimeout(r, 15));
  }
}

async function waitForSelector(selector: string, timeoutMs = 1500): Promise<Element | null> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = document.body.querySelector(selector);
    if (el) return el;
    await flushUi(2);
  }
  return document.body.querySelector(selector);
}

describe('onboarding flow & persistence', () => {
  let rootEl: HTMLElement | null = null;
  let unmountApp: (() => void) | null = null;

  beforeEach(() => {
    ensureLocalStorageMock();
    window.localStorage.clear();
    i18n.global.locale.value = 'zh-cn';
    setActivePinia(createPinia());
  });

  afterEach(() => {
    unmountApp?.();
    unmountApp = null;
    rootEl?.remove();
    rootEl = null;
    document.body.innerHTML = '';
    window.localStorage.clear();
  });

  it('tracks onboarding state and policy version in common storage', () => {
    expect(hasCompletedOnboarding()).toBe(false);

    markOnboardingCompleted();
    expect(hasCompletedOnboarding()).toBe(true);

    const raw = JSON.parse(window.localStorage.getItem('xykcb:common') || '{}');
    expect(raw.onboarding?.policyVersion).toBe(CURRENT_LEGAL_POLICY_VERSION);

    raw.onboarding.policyVersion = '2026-02-09';
    window.localStorage.setItem('xykcb:common', JSON.stringify(raw));
    expect(hasCompletedOnboarding()).toBe(false);

    resetOnboardingState();
    expect(hasCompletedOnboarding()).toBe(false);
  });

  async function mountOnboarding(initialPath: string, loggedIn = false) {
    const StubLogin = defineComponent({ render: () => h('div', { class: 'stub-login' }, 'login') });
    const StubSchedule = defineComponent({ render: () => h('div', { class: 'stub-schedule' }, 'schedule') });
    const StubAbout = defineComponent({ render: () => h('div', { class: 'stub-about' }, 'about') });

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/onboarding', name: 'onboarding', component: OnboardingView },
        { path: '/login', name: 'login', component: StubLogin },
        { path: '/schedule', name: 'schedule', component: StubSchedule },
        { path: '/mine/about', name: 'about', component: StubAbout },
      ],
    });
    await router.push(initialPath);
    await router.isReady();

    const pinia = createPinia();
    setActivePinia(pinia);
    if (loggedIn) {
      const auth = useAuthStore();
      auth.$patch({
        activeAccountId: 'hnit:20250001',
        accounts: [
          {
            id: 'hnit:20250001',
            kind: 'jw',
            school: 'hnit',
            account: '20250001',
            sessionToken: 'test-token',
            expiresAt: 0,
            encryptedCredential: '',
            user: null,
            lastActiveAt: Date.now(),
          },
        ],
      });
    }

    rootEl = document.createElement('div');
    document.body.appendChild(rootEl);

    const app = createApp({ render: () => h(RouterView) });
    app.use(pinia);
    app.use(i18n);
    app.use(router);
    app.mount(rootEl);
    unmountApp = () => app.unmount();

    await flushUi();
    return { router, rootEl };
  }

  it('requires reading/checking consent before enabling start button and routes to login when logged out', async () => {
    const { router, rootEl } = await mountOnboarding('/onboarding', false);

    for (let step = 0; step < 5; step++) {
      const nextBtn = rootEl.querySelector<HTMLButtonElement>('.ob-nav-primary');
      expect(nextBtn).not.toBeNull();
      nextBtn!.click();
      await nextTick();
    }

    const ctaBtn = rootEl.querySelector<HTMLButtonElement>('.ob-cta-btn');
    expect(ctaBtn).not.toBeNull();
    expect(ctaBtn!.disabled).toBe(true);

    const consentLinks = rootEl.querySelectorAll<HTMLButtonElement>('.ob-consent-link');
    expect(consentLinks).toHaveLength(2);

    const checkbox = rootEl.querySelector<HTMLInputElement>('.ob-consent-input');
    expect(checkbox).not.toBeNull();
    expect(checkbox!.checked).toBe(false);

    // Clicking legal links opens the modal without checking consent.
    consentLinks[1]!.click();
    const dialogPanel = await waitForSelector('.legal-dialog-panel');
    await flushUi(4);
    expect(checkbox!.checked).toBe(false);
    expect(dialogPanel).not.toBeNull();
    expect(document.body.textContent).toContain('小雨课程表隐私政策');

    const closeBtn = document.body.querySelector<HTMLButtonElement>('.legal-dialog-header .pill-icon-btn');
    closeBtn?.click();
    await flushUi();

    ctaBtn!.click();
    await nextTick();
    expect(hasCompletedOnboarding()).toBe(false);

    checkbox!.click();
    await nextTick();
    expect(checkbox!.checked).toBe(true);
    expect(ctaBtn!.disabled).toBe(false);

    ctaBtn!.click();
    await flushUi();
    expect(hasCompletedOnboarding()).toBe(true);
    expect(router.currentRoute.value.path).toBe('/login');
  });

  it('routes existing logged-in users back to schedule after completing onboarding', async () => {
    const { router, rootEl } = await mountOnboarding('/onboarding', true);

    rootEl.querySelector<HTMLButtonElement>('.ob-skip-btn')!.click();
    await nextTick();

    const checkbox = rootEl.querySelector<HTMLInputElement>('.ob-consent-input')!;
    checkbox.click();
    await nextTick();

    rootEl.querySelector<HTMLButtonElement>('.ob-cta-btn')!.click();
    await flushUi();
    expect(hasCompletedOnboarding()).toBe(true);
    expect(router.currentRoute.value.path).toBe('/schedule');
  });

  it('hides consent checkbox in preview mode and returns to about page', async () => {
    const { router, rootEl } = await mountOnboarding('/onboarding?preview=1', true);

    expect(rootEl.querySelector('.ob-skip-btn')).toBeNull();
    const dots = rootEl.querySelectorAll<HTMLButtonElement>('.ob-dot');
    expect(dots).toHaveLength(6);
    dots[5]!.click();
    await nextTick();

    expect(rootEl.querySelector('.ob-consent-input')).toBeNull();
    const backBtn = rootEl.querySelector<HTMLButtonElement>('.ob-cta-btn');
    expect(backBtn).not.toBeNull();
    expect(backBtn!.disabled).toBe(false);

    backBtn!.click();
    await flushUi();
    expect(router.currentRoute.value.path).toBe('/mine/about');
    expect(hasCompletedOnboarding()).toBe(false);
  });
});
