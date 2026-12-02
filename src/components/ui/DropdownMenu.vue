<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { pauseBackdropTemporarily } from '@/composables/useAnimationPause';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { centerChildInScrollContainer } from '@/utils/scrollCenter';

export interface DropdownOption {
  value: string;
  label: string;
  badge?: string;
}

const props = withDefaults(
  defineProps<{
    open: boolean;
    anchorEl: HTMLElement | null;
    modelValue: string;
    options: DropdownOption[];
    minWidth?: number;
    ariaLabel?: string;
  }>(),
  {
    minWidth: 140,
    ariaLabel: '',
  }
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
  close: [];
}>();

const menuRef = ref<HTMLElement | null>(null);
const scrollRef = ref<HTMLElement | null>(null);
const menuStyle = ref<Record<string, string>>({});
const scrollStyle = ref<Record<string, string>>({});
const openUpward = ref(false);

function updatePosition(): void {
  const anchor = props.anchorEl;
  if (!anchor || typeof window === 'undefined') return;
  const rect = anchor.getBoundingClientRect();
  const minWidth = Math.max(props.minWidth, Math.round(rect.width));
  const maxWidth = Math.min(300, Math.max(120, window.innerWidth - 20));
  const actualWidth = menuRef.value?.offsetWidth || minWidth;
  const maxLeft = Math.max(10, window.innerWidth - actualWidth - 10);
  const left = Math.min(Math.max(10, rect.left), maxLeft);

  const gap = 6;
  const edgePad = 12;
  const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - gap - edgePad);
  const spaceAbove = Math.max(0, rect.top - gap - edgePad);
  const naturalH = menuRef.value
    ? Math.min(menuRef.value.scrollHeight + 10, 274)
    : Math.min(274, Math.max(48, props.options.length * 38 + 10));
  const upward = spaceBelow < Math.min(naturalH, 160) && spaceAbove > spaceBelow;
  openUpward.value = upward;
  const availableH = upward ? spaceAbove : spaceBelow;
  const scrollMaxHeight = Math.max(88, Math.min(264, availableH - 10));
  const renderedH = menuRef.value?.offsetHeight || Math.min(naturalH, scrollMaxHeight + 10);
  const top = upward
    ? Math.max(edgePad, rect.top - gap - renderedH)
    : Math.min(rect.bottom + gap, Math.max(edgePad, window.innerHeight - edgePad - renderedH));

  menuStyle.value = {
    top: `${top}px`,
    left: `${left}px`,
    minWidth: `${minWidth}px`,
    width: 'max-content',
    maxWidth: `${maxWidth}px`,
    transformOrigin: upward ? 'bottom center' : 'top center',
  };
  scrollStyle.value = {
    maxHeight: `${scrollMaxHeight}px`,
  };
}

let restoreFocusOnClose = false;

function handleEscapeClose(): void {
  restoreFocusOnClose = true;
  emit('close');
}

useEscapeClose(() => props.open, 90, handleEscapeClose);

let listenersAttached = false;

function attachListeners(): void {
  if (listenersAttached || typeof document === 'undefined') return;
  listenersAttached = true;
  document.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('keydown', onKeydown);
  window.addEventListener('resize', onResize);
  window.addEventListener('scroll', onScroll, true);
}

function detachListeners(): void {
  if (!listenersAttached || typeof document === 'undefined') return;
  listenersAttached = false;
  document.removeEventListener('pointerdown', onPointerDown);
  document.removeEventListener('keydown', onKeydown);
  window.removeEventListener('resize', onResize);
  window.removeEventListener('scroll', onScroll, true);
}

watch(
  () => props.open,
  (isOpen, wasOpen) => {
    if (isOpen !== wasOpen) {
      pauseBackdropTemporarily(240);
    }
  }
);

watch(
  () => [props.open, props.anchorEl] as const,
  async ([isOpen]) => {
    if (!isOpen) {
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      const shouldRestore =
        restoreFocusOnClose || Boolean(active && menuRef.value?.contains(active));
      restoreFocusOnClose = false;
      detachListeners();
      if (shouldRestore) {
        await nextTick();
        props.anchorEl?.focus();
      }
      return;
    }
    restoreFocusOnClose = false;
    attachListeners();
    updatePosition();
    await nextTick();
    if (!props.open) return;
    updatePosition();
    await nextTick();
    if (!props.open) return;
    const targetEl =
      scrollRef.value?.querySelector<HTMLElement>('.dropdown-item.active') ||
      scrollRef.value?.querySelector<HTMLElement>('.dropdown-item.has-badge');
    centerChildInScrollContainer(scrollRef.value, targetEl);
  },
  { immediate: true }
);

function selectOption(val: string): void {
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (active && menuRef.value?.contains(active)) {
    restoreFocusOnClose = true;
  }
  emit('update:modelValue', val);
  emit('close');
}

function onKeydown(e: KeyboardEvent): void {
  if (!props.open) return;
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
  const items = Array.from(menuRef.value?.querySelectorAll<HTMLButtonElement>('.dropdown-item') || []);
  if (!items.length) return;
  e.preventDefault();
  const activeIdx = items.findIndex((el) => el === document.activeElement);
  let targetIdx = 0;
  if (e.key === 'Home') {
    targetIdx = 0;
  } else if (e.key === 'End') {
    targetIdx = items.length - 1;
  } else if (e.key === 'ArrowDown') {
    if (activeIdx >= 0) {
      targetIdx = (activeIdx + 1) % items.length;
    } else {
      const selectedIdx = items.findIndex((el) => el.classList.contains('active'));
      targetIdx = selectedIdx >= 0 ? (selectedIdx + 1) % items.length : 0;
    }
  } else if (e.key === 'ArrowUp') {
    if (activeIdx >= 0) {
      targetIdx = (activeIdx - 1 + items.length) % items.length;
    } else {
      const selectedIdx = items.findIndex((el) => el.classList.contains('active'));
      targetIdx = selectedIdx >= 0 ? (selectedIdx - 1 + items.length) % items.length : items.length - 1;
    }
  }
  const target = items[targetIdx];
  target?.focus();
  target?.scrollIntoView({ block: 'nearest' });
}

function onPointerDown(e: PointerEvent): void {
  if (!props.open) return;
  const target = e.target as Node | null;
  if (!target) return;
  if (target instanceof Element && target.closest('.custom-scrollbar-layer')) return;
  if (menuRef.value?.contains(target) || props.anchorEl?.contains(target)) return;
  emit('close');
}

function onResize(): void {
  if (props.open) {
    updatePosition();
  }
}

function onScroll(e: Event): void {
  if (!props.open) return;
  const target = e.target as Node | null;
  if (target && (target === menuRef.value || menuRef.value?.contains(target))) return;
  emit('close');
}

onBeforeUnmount(() => {
  detachListeners();
});
</script>

<template>
  <Teleport to="body">
    <Transition name="dropdown">
      <div
        v-if="open"
        ref="menuRef"
        class="dropdown-menu"
        :class="{ 'open-upward': openUpward }"
        :style="menuStyle"
      >
        <div
          ref="scrollRef"
          class="dropdown-scroll"
          role="listbox"
          :aria-label="ariaLabel"
          :style="scrollStyle"
        >
          <button
            v-for="opt in options"
            :key="opt.value"
            type="button"
            role="option"
            class="dropdown-item"
            :class="{ active: opt.value === modelValue, 'has-badge': Boolean(opt.badge) }"
            :aria-selected="opt.value === modelValue"
            @click="selectOption(opt.value)"
          >
            <span class="dropdown-item-left">
              <span class="dropdown-item-label">{{ opt.label }}</span>
              <span v-if="opt.badge" class="dropdown-badge">{{ opt.badge }}</span>
            </span>
            <i v-if="opt.value === modelValue" class="ri-check-line dropdown-check" aria-hidden="true"></i>
          </button>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.dropdown-menu {
  position: fixed;
  z-index: 90;
  padding: 4px;
  border-radius: 12px;
  overflow: hidden;
  contain: layout style;
  border: 1px solid var(--border-strong);
  background: var(--surface-popover);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  box-shadow: var(--surface-popover-shadow);
}

.dropdown-scroll {
  position: relative;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dropdown-item {
  width: 100%;
  min-height: 34px;
  padding: 5px 10px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13.5px;
  color: var(--text-1);
  transition: background-color 0.12s ease, color 0.12s ease;
  flex-shrink: 0;
}

.dropdown-item:hover {
  background: var(--surface-hover);
}

.dropdown-item.active {
  background: var(--brand-softer);
  color: var(--brand-ink);
  font-weight: 600;
}

.dropdown-item-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.dropdown-item-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dropdown-badge {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-ink);
  font-weight: 500;
  flex-shrink: 0;
}

.dropdown-check {
  font-size: 15px;
  color: var(--brand-ink);
  flex-shrink: 0;
}

.dropdown-enter-active {
  will-change: transform, opacity;
  transition:
    opacity 0.16s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.16s cubic-bezier(0.22, 1, 0.36, 1);
  transform-origin: top center;
}

.dropdown-leave-active {
  will-change: transform, opacity;
  transition: opacity 0.12s ease, transform 0.12s ease;
  transform-origin: top center;
}

.dropdown-enter-active.open-upward,
.dropdown-leave-active.open-upward {
  transform-origin: bottom center;
}

.dropdown-enter-from,
.dropdown-leave-to {
  opacity: 0;
  transform: translate3d(0, -4px, 0) scale(0.985);
}

.open-upward.dropdown-enter-from,
.open-upward.dropdown-leave-to {
  transform: translate3d(0, 4px, 0) scale(0.985);
}
</style>
