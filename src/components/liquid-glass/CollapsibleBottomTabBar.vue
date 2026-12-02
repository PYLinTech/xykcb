<script setup lang="ts">
import { computed, ref } from 'vue';
import LiquidGlassFilter from './LiquidGlassFilter.vue';
import LiquidGlassNavBar, { type NavBarItem } from './LiquidGlassNavBar.vue';
import { supportsSvgBackdropFilter, type OpticalFilterConfig } from './opticalEngine';

defineProps<{
  modelValue: string;
  items: NavBarItem[];
  collapsed: boolean;
  ariaLabel?: string;
  collapseLabel: string;
  expandLabel: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string];
  'update:collapsed': [value: boolean];
}>();

const EXPANDED_TOGGLE_FILTER_CONFIG: OpticalFilterConfig = {
  width: 42,
  height: 42,
  radius: 21,
  bezelWidth: 14,
  glassThickness: 140,
  refractiveIndex: 1.3,
  bezelType: 'convex_squircle',
  blur: 2,
  specularOpacity: 1,
  specularSaturation: 19,
};

const COLLAPSED_TOGGLE_FILTER_CONFIG: OpticalFilterConfig = {
  width: 42,
  height: 42,
  radius: 21,
  bezelWidth: 10,
  glassThickness: 90,
  refractiveIndex: 1.3,
  bezelType: 'convex_squircle',
  blur: 0,
  specularOpacity: 0.5,
  specularSaturation: 8,
};

const expandedFilterRef = ref<InstanceType<typeof LiquidGlassFilter> | null>(null);
const collapsedFilterRef = ref<InstanceType<typeof LiquidGlassFilter> | null>(null);
const togglePressed = ref(false);
const useSvgBackdrop = supportsSvgBackdropFilter();

const expandedScaleRatio = computed(() => (togglePressed.value ? 0.58 : 0.4));
const collapsedScaleRatio = computed(() => (togglePressed.value ? 0.38 : 0.14));

function buildToggleBackdropStyle(filterId: string | undefined, fallback: string) {
  const val = useSvgBackdrop && filterId ? `url(#${filterId})` : fallback;
  return {
    backdropFilter: val,
    WebkitBackdropFilter: val,
  };
}

const expandedBackdropStyle = computed(() =>
  buildToggleBackdropStyle(
    expandedFilterRef.value?.filterId,
    'blur(20px) saturate(190%) brightness(1.03)'
  )
);

const collapsedBackdropStyle = computed(() =>
  buildToggleBackdropStyle(collapsedFilterRef.value?.filterId, 'blur(4px) saturate(140%)')
);
</script>

<template>
  <div class="tabbar-stage">
    <LiquidGlassFilter
      ref="expandedFilterRef"
      :config="EXPANDED_TOGGLE_FILTER_CONFIG"
      :scale-ratio="expandedScaleRatio"
    />
    <LiquidGlassFilter
      ref="collapsedFilterRef"
      :config="COLLAPSED_TOGGLE_FILTER_CONFIG"
      :scale-ratio="collapsedScaleRatio"
    />

    <div class="tabbar-dock" :class="{ 'is-collapsed': collapsed }">
      <div class="tabbar-pill-slot" :class="{ 'is-collapsed': collapsed }" :aria-hidden="collapsed">
        <LiquidGlassNavBar
          :model-value="modelValue"
          :items="items"
          orientation="horizontal"
          :aria-label="ariaLabel"
          @update:model-value="emit('update:modelValue', $event)"
        />
      </div>

      <button
        type="button"
        class="tabbar-toggle-btn"
        :class="{ 'is-collapsed': collapsed }"
        :aria-expanded="!collapsed"
        :aria-label="collapsed ? expandLabel : collapseLabel"
        :title="collapsed ? expandLabel : collapseLabel"
        @pointerdown="togglePressed = true"
        @pointerup="togglePressed = false"
        @pointercancel="togglePressed = false"
        @pointerleave="togglePressed = false"
        @click="emit('update:collapsed', !collapsed)"
      >
        <span
          class="tabbar-toggle-bg is-expanded-layer"
          :class="{ 'is-active': !collapsed }"
          :style="expandedBackdropStyle"
          aria-hidden="true"
        ></span>
        <span
          class="tabbar-toggle-bg is-collapsed-layer"
          :class="{ 'is-active': collapsed }"
          :style="collapsedBackdropStyle"
          aria-hidden="true"
        ></span>
        <i
          class="ri-arrow-right-s-line tabbar-toggle-icon"
          :class="{ 'is-collapsed': collapsed }"
          aria-hidden="true"
        ></i>
      </button>
    </div>
  </div>
</template>

<style scoped>
.tabbar-stage {
  position: relative;
  width: 100%;
  height: 46px;
  pointer-events: none;
  overflow: visible;
}

.tabbar-dock {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 254px;
  height: 46px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  pointer-events: none;
  will-change: transform;
  transform: translateX(min(0px, calc(143px - 50cqw)));
  transition: transform 360ms cubic-bezier(0.22, 1, 0.36, 1);
}

[dir="rtl"] .tabbar-dock {
  right: auto;
  left: 0;
  transform: translateX(max(0px, calc(50cqw - 143px)));
}

.tabbar-dock.is-collapsed,
[dir="rtl"] .tabbar-dock.is-collapsed {
  transform: translateX(0);
}

.tabbar-pill-slot {
  position: relative;
  z-index: 1;
  width: 204px;
  height: 46px;
  flex-shrink: 0;
  transform-origin: right center;
  pointer-events: auto;
  opacity: 1;
  visibility: visible;
  transform: translateX(0) scale(1);
  will-change: transform, opacity;
  transition:
    transform 360ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 240ms cubic-bezier(0.22, 1, 0.36, 1) 40ms,
    visibility 0s linear 0s;
}

[dir="rtl"] .tabbar-pill-slot {
  transform-origin: left center;
}

.tabbar-pill-slot.is-collapsed {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transform: translateX(32px) scale(0.76, 0.84);
  transition:
    transform 340ms cubic-bezier(0.32, 0.72, 0, 1),
    opacity 210ms cubic-bezier(0.4, 0, 0.2, 1),
    visibility 0s linear 340ms;
}

[dir="rtl"] .tabbar-pill-slot.is-collapsed {
  transform: translateX(-32px) scale(0.76, 0.84);
}

.tabbar-toggle-btn {
  position: relative;
  z-index: 2;
  width: 42px;
  height: 42px;
  flex-shrink: 0;
  border-radius: 50%;
  display: grid;
  place-items: center;
  pointer-events: auto;
  user-select: none;
  touch-action: manipulation;
  transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.tabbar-toggle-btn:active {
  transform: scale(0.92);
}

.tabbar-toggle-bg {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  pointer-events: none;
  opacity: 0;
  transform: translate3d(0, 0, 0);
  transition:
    opacity 320ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 220ms ease;
}

.tabbar-toggle-bg.is-active {
  opacity: 1;
}

.tabbar-toggle-bg.is-expanded-layer {
  background: var(--vlg-glass-bg);
  box-shadow: var(--vlg-nav-shadow);
}

.tabbar-toggle-bg.is-collapsed-layer {
  background: var(--vlg-collapsed-bg);
  box-shadow: var(--vlg-collapsed-shadow);
}

.tabbar-toggle-btn.is-collapsed:hover .tabbar-toggle-bg.is-collapsed-layer {
  background: var(--vlg-collapsed-hover-bg);
}

.tabbar-toggle-icon {
  position: relative;
  z-index: 1;
  font-size: 23px;
  color: var(--text-2);
  transform: rotate(0deg);
  transition:
    transform 340ms cubic-bezier(0.22, 1, 0.36, 1),
    color 220ms ease,
    opacity 240ms ease;
}

.tabbar-toggle-btn:hover .tabbar-toggle-icon {
  color: var(--text-1);
}

.tabbar-toggle-icon.is-collapsed {
  transform: rotate(-180deg);
  color: var(--brand-ink);
  opacity: 0.68;
}

[dir="rtl"] .tabbar-toggle-icon.is-collapsed {
  transform: rotate(180deg);
}

.tabbar-toggle-btn.is-collapsed:hover .tabbar-toggle-icon,
.tabbar-toggle-btn.is-collapsed:active .tabbar-toggle-icon {
  opacity: 1;
}

@media (prefers-reduced-transparency: reduce) {
  .tabbar-toggle-bg.is-expanded-layer,
  .tabbar-toggle-bg.is-collapsed-layer {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    background: var(--bar-bg);
  }
}
</style>
