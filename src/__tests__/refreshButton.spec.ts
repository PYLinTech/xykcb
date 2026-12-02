import { createApp, nextTick, reactive } from 'vue';
import { createI18n } from 'vue-i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RefreshButton from '@/components/ui/RefreshButton.vue';

function setupFakeRaf() {
  let currentTime = 1000;
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();

  const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => currentTime);
  const rafSpy = vi
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation((cb: FrameRequestCallback) => {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    });
  const cafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id: number) => {
    callbacks.delete(id);
  });

  const advanceFrames = (stepMs: number, count: number) => {
    for (let i = 0; i < count; i++) {
      currentTime += stepMs;
      const pending = Array.from(callbacks.entries());
      callbacks.clear();
      for (const [, cb] of pending) {
        cb(currentTime);
      }
    }
  };

  return {
    advanceFrames,
    activeCount: () => callbacks.size,
    restore: () => {
      perfSpy.mockRestore();
      rafSpy.mockRestore();
      cafSpy.mockRestore();
    },
  };
}

function parseRotateDeg(transform: string): number {
  const m = transform.match(/rotate\(([-0-9.]+)deg\)/);
  return m ? Number(m[1]) : 0;
}

function mountTwoButtons() {
  const root = document.createElement('div');
  document.body.appendChild(root);

  const state = reactive({
    loadingA: false,
    loadingB: false,
    countA: 0,
    countB: 0,
  });

  const i18n = createI18n({
    legacy: false,
    locale: 'zh-cn',
    messages: {
      'zh-cn': { app: { refresh: '刷新' } },
    },
  });

  const app = createApp({
    components: { RefreshButton },
    setup() {
      return { state };
    },
    template: `
      <div>
        <RefreshButton class="btn-a" :loading="state.loadingA" @refresh="state.countA++" />
        <RefreshButton class="btn-b" :loading="state.loadingB" @refresh="state.countB++" />
      </div>
    `,
  });
  app.use(i18n);
  app.mount(root);

  const btnA = root.querySelector('.btn-a') as HTMLButtonElement;
  const iconA = btnA.querySelector('.ri-refresh-line') as HTMLElement;
  const btnB = root.querySelector('.btn-b') as HTMLButtonElement;
  const iconB = btnB.querySelector('.ri-refresh-line') as HTMLElement;

  const cleanup = () => {
    app.unmount();
    root.remove();
  };

  return { state, btnA, iconA, btnB, iconB, cleanup };
}

describe('RefreshButton', () => {
  let raf: ReturnType<typeof setupFakeRaf>;

  beforeEach(() => {
    raf = setupFakeRaf();
  });

  afterEach(() => {
    raf.restore();
  });

  it('keeps spin strictly click-driven per instance, uses a snappy spring without stacking, and blocks duplicate refreshes', async () => {
    const { state, btnA, iconA, btnB, iconB, cleanup } = mountTwoButtons();

    // 1. Toggling loading on an unclicked instance does NOT auto-spin it
    state.loadingB = true;
    await nextTick();
    raf.advanceFrames(16, 10);
    expect(raf.activeCount()).toBe(0);
    expect(iconB.style.transform).toBe('');
    state.loadingB = false;
    await nextTick();

    // 2. Clicking btnA triggers a snappy spring (> 180deg within 200ms) only on iconA
    btnA.click();
    expect(state.countA).toBe(1);
    expect(state.countB).toBe(0);
    expect(raf.activeCount()).toBe(1);

    raf.advanceFrames(16, 12); // ~192ms
    const angle200 = parseRotateDeg(iconA.style.transform);
    expect(angle200).toBeGreaterThan(180);
    expect(iconB.style.transform).toBe('');

    // 3. Rapid repeated clicks on btnA do NOT stack loops or emit duplicate refreshes, nor jump backward
    btnA.click();
    btnA.click();
    btnA.click();
    expect(state.countA).toBe(1);
    expect(raf.activeCount()).toBe(1);

    raf.advanceFrames(16, 5);
    const angleAfter = parseRotateDeg(iconA.style.transform);
    expect(angleAfter).toBeGreaterThan(angle200);

    // 4. While loadingA is true, animation keeps coasting smoothly and clicks are still ignored
    state.loadingA = true;
    await nextTick();
    raf.advanceFrames(16, 60);
    expect(raf.activeCount()).toBe(1);
    btnA.click();
    expect(state.countA).toBe(1);

    // Clicking independent btnB still works independently
    btnB.click();
    expect(state.countB).toBe(1);

    // 5. Once loadingA finishes and spring settles, iconA returns to '' and accepts a new refresh
    state.loadingA = false;
    await nextTick();
    raf.advanceFrames(16, 120);
    expect(raf.activeCount()).toBe(0);
    expect(iconA.style.transform).toBe('');
    expect(iconB.style.transform).toBe('');

    btnA.click();
    expect(state.countA).toBe(2);

    cleanup();
  });
});
