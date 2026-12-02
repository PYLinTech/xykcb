import { createApp, defineComponent, h, nextTick, ref, watch } from 'vue';
import { afterEach, describe, expect, it } from 'vitest';
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue';
import ModalScrimHost from '@/components/ui/ModalScrimHost.vue';
import SlideDrawer from '@/components/ui/SlideDrawer.vue';
import { useModalScrim, useModalScrimState } from '@/composables/useModalScrim';
import { i18n } from '@/i18n';

async function flushUi(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
    await nextTick();
  }
}

describe('ModalScrimHost & useModalScrim', () => {
  let activeCleanup: (() => void) | null = null;

  afterEach(() => {
    activeCleanup?.();
    activeCleanup = null;
    document.body.innerHTML = '';
  });

  function mountHost<T extends Record<string, unknown>>(
    setupFn: () => T
  ): { state: T; unmount: () => void } {
    const container = document.createElement('div');
    document.body.appendChild(container);
    let exposed!: T;

    const Root = defineComponent({
      setup() {
        exposed = setupFn();
        return () => [
          h(ModalScrimHost),
          h('div', { id: 'test-slot' }),
        ];
      },
    });

    const app = createApp(Root);
    app.use(i18n);
    app.mount(container);

    activeCleanup = () => {
      app.unmount();
      container.remove();
    };

    return {
      state: exposed,
      unmount: () => {
        activeCleanup?.();
        activeCleanup = null;
      },
    };
  }

  it('mounts a single scrim at zIndex - 1 when SlideDrawer opens and hides on close', async () => {
    const drawerOpen = ref(false);
    const { visible, zIndex } = useModalScrimState();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const Root = defineComponent({
      setup() {
        return () => [
          h(ModalScrimHost),
          h(SlideDrawer, { open: drawerOpen.value, title: 'Detail', zIndex: 95 }),
        ];
      },
    });
    const app = createApp(Root);
    app.use(i18n);
    app.mount(container);
    activeCleanup = () => {
      app.unmount();
      container.remove();
    };

    expect(visible.value).toBe(false);
    expect(document.querySelectorAll('.modal-scrim').length).toBe(0);

    drawerOpen.value = true;
    await flushUi();

    expect(visible.value).toBe(true);
    expect(zIndex.value).toBe(94);
    const scrims = document.querySelectorAll<HTMLElement>('.modal-scrim');
    expect(scrims.length).toBe(1);
    expect(scrims[0].style.zIndex).toBe('94');

    drawerOpen.value = false;
    await flushUi();

    expect(visible.value).toBe(false);
  });

  it('keeps the scrim continuously mounted with no drop to false during synchronous handoff', async () => {
    const drawerOpen = ref(true);
    const customOpen = ref(false);
    const { visible } = useModalScrimState();
    const transitions: boolean[] = [];

    const container = document.createElement('div');
    document.body.appendChild(container);

    const CustomMock = defineComponent({
      props: { open: { type: Boolean, required: true } },
      setup(props) {
        useModalScrim(() => props.open, () => 95);
        return () => (props.open ? h('div', { class: 'custom-mock' }) : null);
      },
    });

    const Root = defineComponent({
      setup() {
        return () => [
          h(ModalScrimHost),
          h(SlideDrawer, { open: drawerOpen.value, title: 'Detail', zIndex: 95 }),
          h(CustomMock, { open: customOpen.value }),
        ];
      },
    });
    const app = createApp(Root);
    app.use(i18n);
    app.mount(container);
    activeCleanup = () => {
      app.unmount();
      container.remove();
    };

    await flushUi();
    const initialScrim = document.querySelector('.modal-scrim');
    expect(initialScrim).not.toBeNull();
    expect(visible.value).toBe(true);

    const stopWatch = watch(
      visible,
      (val) => {
        transitions.push(val);
      },
      { flush: 'sync' }
    );

    // Synchronous handoff: close drawer and open second modal in the same tick
    drawerOpen.value = false;
    customOpen.value = true;
    await flushUi();

    stopWatch();
    expect(transitions).toEqual([]);
    expect(visible.value).toBe(true);
    const afterScrim = document.querySelector('.modal-scrim');
    expect(afterScrim).toBe(initialScrim);

    customOpen.value = false;
    await flushUi();
    expect(visible.value).toBe(false);
  });

  it('renders only one scrim and elevates z-index from 94 to 104 when ConfirmDialog stacks over SlideDrawer', async () => {
    const drawerOpen = ref(false);
    const confirmOpen = ref(false);
    const { visible, zIndex } = useModalScrimState();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const Root = defineComponent({
      setup() {
        return () => [
          h(ModalScrimHost),
          h(SlideDrawer, { open: drawerOpen.value, title: 'Detail', zIndex: 95 }),
          h(ConfirmDialog, {
            open: confirmOpen.value,
            title: 'Confirm',
            message: 'Proceed?',
            confirmText: 'OK',
            cancelText: 'Cancel',
          }),
        ];
      },
    });
    const app = createApp(Root);
    app.use(i18n);
    app.mount(container);
    activeCleanup = () => {
      app.unmount();
      container.remove();
    };

    drawerOpen.value = true;
    await flushUi();
    expect(visible.value).toBe(true);
    expect(zIndex.value).toBe(94);
    const scrimNode = document.querySelector<HTMLElement>('.modal-scrim');
    expect(document.querySelectorAll('.modal-scrim').length).toBe(1);

    // Stack ConfirmDialog (z-index: 105) above SlideDrawer (z-index: 95)
    confirmOpen.value = true;
    await flushUi();
    expect(visible.value).toBe(true);
    expect(zIndex.value).toBe(104);
    expect(document.querySelectorAll('.modal-scrim').length).toBe(1);
    expect(document.querySelector('.modal-scrim')).toBe(scrimNode);
    expect(scrimNode?.style.zIndex).toBe('104');

    // Close ConfirmDialog while SlideDrawer remains open -> returns to 94 without hiding
    confirmOpen.value = false;
    await flushUi();
    expect(visible.value).toBe(true);
    expect(zIndex.value).toBe(94);
    expect(document.querySelector('.modal-scrim')).toBe(scrimNode);

    drawerOpen.value = false;
    await flushUi();
    expect(visible.value).toBe(false);
  });

  it('elevates scrim to 119 for high-z SlideDrawer (ReauthDrawer) and retains 119 while closing', async () => {
    const reauthOpen = ref(true);
    const { visible, zIndex } = useModalScrimState();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const Root = defineComponent({
      setup() {
        return () => [
          h(ModalScrimHost),
          h(SlideDrawer, { open: reauthOpen.value, title: 'Reauth', zIndex: 120 }),
        ];
      },
    });
    const app = createApp(Root);
    app.use(i18n);
    app.mount(container);
    activeCleanup = () => {
      app.unmount();
      container.remove();
    };

    await flushUi();
    expect(visible.value).toBe(true);
    expect(zIndex.value).toBe(119);

    reauthOpen.value = false;
    await flushUi();
    expect(visible.value).toBe(false);
    expect(zIndex.value).toBe(119);
  });

  it('cleans up active scrim entry when an open overlay unmounts', async () => {
    const { visible, activeCount } = useModalScrimState();
    const { unmount } = mountHost(() => {
      useModalScrim(() => true, () => 95);
      return {};
    });

    await flushUi();
    expect(visible.value).toBe(true);
    expect(activeCount.value).toBe(1);

    unmount();
    await flushUi();
    expect(activeCount.value).toBe(0);
    expect(visible.value).toBe(false);
  });
});
