<template>
  <Teleport to="body">
    <div
      v-if="settingsStore.themeTransition.active"
      :key="settingsStore.themeTransition.seq"
      :class="[
        'theme-transition-overlay',
        `to-${settingsStore.themeTransition.to}`,
        { 'is-closing': settingsStore.themeTransition.closing },
      ]"
      aria-hidden="true"
      @pointerdown.stop.prevent
      @click.stop.prevent
    >
      <div
        :class="[
          'theme-transition-veil',
          { 'is-closing': settingsStore.themeTransition.closing },
        ]"
      >
        <div :class="['sky-layer', settingsStore.themeTransition.to === 'dark' ? 'sky-day' : 'sky-night']" />
        <div :class="['sky-layer', 'sky-to', settingsStore.themeTransition.to === 'dark' ? 'sky-night' : 'sky-day']" />

        <div v-if="settingsStore.themeTransition.to === 'dark'" class="stars-layer">
          <span
            v-for="star in STAR_SPECS"
            :key="star.id"
            class="star-sparkle"
            :style="{
              left: `calc(50% + ${star.sx}px)`,
              top: `calc(44% + ${star.sy}px)`,
              width: `${star.size}px`,
              height: `${star.size}px`,
              '--star-delay': `${star.delay}ms`,
            }"
          >
            <svg viewBox="0 0 24 24" class="star-svg star-twinkle">
              <path
                d="M12 1.5L14.4 9.6L22.5 12L14.4 14.4L12 22.5L9.6 14.4L1.5 12L9.6 9.6Z"
                fill="#fef3c7"
              />
            </svg>
          </span>
        </div>

        <div class="celestial-stage">
          <div class="celestial-aura">
            <div class="celestial-aura-core" />
          </div>

          <!-- Outgoing celestial body -->
          <div class="orbit-body orbit-set">
            <div class="orbit-set-fade">
              <!-- Outgoing Sun (when switching light -> dark) -->
              <svg
                v-if="settingsStore.themeTransition.to === 'dark'"
                viewBox="0 0 120 120"
                class="celestial-svg sun-glow"
              >
                <defs>
                  <radialGradient :id="`${sunCoronaId}-out`" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stop-color="rgba(254, 240, 138, 0.36)" />
                    <stop offset="65%" stop-color="rgba(251, 191, 36, 0.14)" />
                    <stop offset="100%" stop-color="rgba(245, 158, 11, 0)" />
                  </radialGradient>
                  <radialGradient :id="`${sunGradId}-out`" cx="40%" cy="36%" r="64%">
                    <stop offset="0%" stop-color="#fffde7" />
                    <stop offset="52%" stop-color="#fde047" />
                    <stop offset="100%" stop-color="#f59e0b" />
                  </radialGradient>
                </defs>
                <circle cx="60" cy="60" r="30" :fill="`url(#${sunCoronaId}-out)`" />
                <g class="sun-rays-retract">
                  <g class="sun-rays-spin-out">
                    <line
                      v-for="deg in RAY_ANGLES"
                      :key="deg"
                      x1="60"
                      y1="15"
                      x2="60"
                      y2="29"
                      stroke="#fbbf24"
                      stroke-width="4.4"
                      stroke-linecap="round"
                      :transform="`rotate(${deg} 60 60)`"
                    />
                  </g>
                </g>
                <circle cx="60" cy="60" r="23" :fill="`url(#${sunGradId}-out)`" />
              </svg>

              <!-- Outgoing Moon (when switching dark -> light, style preserved) -->
              <svg v-else viewBox="0 0 120 120" class="celestial-svg moon-glow">
                <defs>
                  <linearGradient :id="`${moonGradId}-out`" x1="20%" y1="15%" x2="85%" y2="85%">
                    <stop offset="0%" stop-color="#fef9c3" />
                    <stop offset="60%" stop-color="#fde68a" />
                    <stop offset="100%" stop-color="#cbd5e1" />
                  </linearGradient>
                  <mask :id="`${moonMaskId}-out`">
                    <rect width="120" height="120" fill="#ffffff" />
                    <circle cx="75" cy="46" r="27" fill="#000000" />
                  </mask>
                </defs>
                <circle
                  cx="58"
                  cy="62"
                  r="32"
                  :fill="`url(#${moonGradId}-out)`"
                  :mask="`url(#${moonMaskId}-out)`"
                />
              </svg>
            </div>
          </div>

          <!-- Incoming celestial body -->
          <div class="orbit-body orbit-rise">
            <div class="orbit-rise-fade">
              <!-- Incoming Moon (when switching light -> dark, style preserved) -->
              <div v-if="settingsStore.themeTransition.to === 'dark'" class="moon-float-layer">
                <svg viewBox="0 0 120 120" class="celestial-svg moon-glow">
                  <defs>
                    <linearGradient :id="`${moonGradId}-in`" x1="20%" y1="15%" x2="85%" y2="85%">
                      <stop offset="0%" stop-color="#fef9c3" />
                      <stop offset="55%" stop-color="#fde68a" />
                      <stop offset="100%" stop-color="#e2e8f0" />
                    </linearGradient>
                    <mask :id="`${moonMaskId}-in`">
                      <rect width="120" height="120" fill="#ffffff" />
                      <circle cx="75" cy="46" r="27" fill="#000000" />
                    </mask>
                  </defs>
                  <circle
                    cx="58"
                    cy="62"
                    r="32"
                    :fill="`url(#${moonGradId}-in)`"
                    :mask="`url(#${moonMaskId}-in)`"
                  />
                </svg>
              </div>

              <!-- Incoming Sun (when switching dark -> light) -->
              <div v-else class="sun-float-layer">
                <svg viewBox="0 0 120 120" class="celestial-svg sun-glow">
                  <defs>
                    <radialGradient :id="`${sunCoronaId}-in`" cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stop-color="rgba(254, 240, 138, 0.36)" />
                      <stop offset="65%" stop-color="rgba(251, 191, 36, 0.14)" />
                      <stop offset="100%" stop-color="rgba(245, 158, 11, 0)" />
                    </radialGradient>
                    <radialGradient :id="`${sunGradId}-in`" cx="40%" cy="36%" r="64%">
                      <stop offset="0%" stop-color="#fffde7" />
                      <stop offset="52%" stop-color="#fde047" />
                      <stop offset="100%" stop-color="#f59e0b" />
                    </radialGradient>
                  </defs>
                  <circle cx="60" cy="60" r="30" :fill="`url(#${sunCoronaId}-in)`" />
                  <g class="sun-rays-bloom">
                    <g class="sun-rays-spin-in">
                      <line
                        v-for="deg in RAY_ANGLES"
                        :key="deg"
                        x1="60"
                        y1="15"
                        x2="60"
                        y2="29"
                        stroke="#fbbf24"
                        stroke-width="4.4"
                        stroke-linecap="round"
                        :transform="`rotate(${deg} 60 60)`"
                      />
                    </g>
                  </g>
                  <circle cx="60" cy="60" r="23" :fill="`url(#${sunGradId}-in)`" />
                </svg>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { useId } from 'vue'
import { useSettingsStore } from '@/stores/settings'

const settingsStore = useSettingsStore()

const uid = useId()
const sunCoronaId = `theme-sun-corona-${uid}`
const sunGradId = `theme-sun-grad-${uid}`
const moonGradId = `theme-moon-grad-${uid}`
const moonMaskId = `theme-moon-mask-${uid}`

const RAY_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315]

const STAR_SPECS = [
  { id: 1, sx: -124, sy: -86, size: 15, delay: 320 },
  { id: 2, sx: 118, sy: -74, size: 13, delay: 390 },
  { id: 3, sx: -146, sy: 16, size: 11, delay: 450 },
  { id: 4, sx: 142, sy: 24, size: 16, delay: 355 },
  { id: 5, sx: -62, sy: -128, size: 10, delay: 495 },
  { id: 6, sx: 58, sy: -116, size: 12, delay: 425 },
  { id: 7, sx: 88, sy: 92, size: 11, delay: 530 },
]
</script>

<style scoped>
.theme-transition-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
  contain: strict;
  will-change: opacity;
  pointer-events: auto;
  touch-action: none;
  user-select: none;
  overflow: hidden;
  animation: veil-in 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.theme-transition-overlay.is-closing {
  pointer-events: none;
}

.theme-transition-veil {
  position: relative;
  width: 100%;
  height: 100%;
  contain: strict;
  will-change: opacity;
}

.theme-transition-veil.is-closing {
  animation: veil-out 240ms cubic-bezier(0.4, 0, 0.2, 1) forwards;
}

.sky-layer {
  position: absolute;
  inset: 0;
}

.sky-day {
  background:
    radial-gradient(60% 45% at 50% 44%, rgba(254, 240, 138, 0.56) 0%, rgba(253, 224, 71, 0) 100%),
    linear-gradient(
      180deg,
      rgba(186, 230, 253, 1) 0%,
      rgba(224, 242, 254, 0.99) 56%,
      rgba(254, 249, 195, 0.99) 100%
    );
}

.sky-night {
  background:
    radial-gradient(58% 45% at 50% 44%, rgba(56, 189, 248, 0.16) 0%, rgba(30, 41, 59, 0) 100%),
    linear-gradient(
      180deg,
      rgba(6, 10, 24, 1) 0%,
      rgba(15, 23, 42, 0.99) 58%,
      rgba(30, 41, 59, 0.99) 100%
    );
}

.sky-to {
  opacity: 0;
  will-change: opacity;
  animation: sky-crossfade 520ms cubic-bezier(0.4, 0, 0.2, 1) 140ms both;
}

.stars-layer {
  position: absolute;
  inset: 0;
}

.star-sparkle {
  position: absolute;
  opacity: 0;
  will-change: transform, opacity;
  animation: star-in 380ms cubic-bezier(0.22, 1, 0.36, 1) var(--star-delay) both;
}

.star-svg {
  display: block;
  width: 100%;
  height: 100%;
}

.star-twinkle {
  transform-origin: center;
  will-change: transform, opacity;
  animation: star-pulse 620ms ease-in-out calc(var(--star-delay) + 280ms) infinite alternate;
}

.celestial-stage {
  position: absolute;
  left: 50%;
  top: 44%;
  width: 168px;
  height: 168px;
  transform: translate3d(-50%, -50%, 0);
}

.celestial-aura {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 240px;
  height: 240px;
  transform: translate3d(-50%, -50%, 0) scale(0.65);
  opacity: 0;
  will-change: transform, opacity;
  animation: aura-bloom 620ms cubic-bezier(0.22, 1, 0.36, 1) 240ms both;
}

.celestial-aura-core {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  will-change: transform, opacity;
  animation: aura-breathe 2.6s ease-in-out 860ms infinite alternate;
}

.to-dark .celestial-aura-core {
  background: radial-gradient(
    circle,
    rgba(253, 230, 138, 0.3) 0%,
    rgba(147, 197, 253, 0.14) 52%,
    transparent 74%
  );
}

.to-light .celestial-aura-core {
  background: radial-gradient(
    circle,
    rgba(253, 224, 71, 0.48) 0%,
    rgba(251, 191, 36, 0.2) 50%,
    transparent 76%
  );
}

.orbit-body {
  position: absolute;
  inset: 0;
  transform-origin: 50% 240%;
  will-change: transform;
}

.orbit-set-fade,
.orbit-rise-fade {
  width: 100%;
  height: 100%;
  will-change: transform, opacity;
}

.moon-float-layer,
.sun-float-layer {
  width: 100%;
  height: 100%;
  will-change: transform;
}

.celestial-svg {
  display: block;
  width: 100%;
  height: 100%;
}

.sun-glow {
  filter: drop-shadow(0 0 20px rgba(251, 191, 36, 0.5));
}

.moon-glow {
  filter: drop-shadow(0 0 18px rgba(253, 230, 138, 0.45));
}

/* Outgoing body smoothly sets toward the lower-right horizon */
.orbit-set {
  animation: orbit-arc-set 380ms cubic-bezier(0.45, 0, 0.85, 0.5) both;
}

.orbit-set-fade {
  animation: fade-scale-out 320ms cubic-bezier(0.4, 0, 1, 1) 40ms both;
}

/* Incoming body rises monotonically from the lower-left horizon to zenith */
.orbit-rise {
  animation: orbit-arc-rise 600ms cubic-bezier(0.18, 0.88, 0.28, 1) 140ms both;
}

.orbit-rise-fade {
  animation: fade-scale-in 480ms cubic-bezier(0.22, 1, 0.36, 1) 140ms both;
}

/* Single uninterrupted curves on Sun rays & weightless celestial float */
.sun-rays-retract {
  transform-box: view-box;
  transform-origin: 60px 60px;
  animation: rays-retract 360ms cubic-bezier(0.4, 0, 1, 1) both;
}

.sun-rays-spin-out {
  transform-box: view-box;
  transform-origin: 60px 60px;
  animation: rays-spin-out 420ms linear both;
}

.sun-rays-bloom {
  transform-box: view-box;
  transform-origin: 60px 60px;
  animation: rays-bloom 660ms cubic-bezier(0.22, 1, 0.36, 1) 180ms both;
}

.sun-rays-spin-in {
  transform-box: view-box;
  transform-origin: 60px 60px;
  animation: rays-spin-in 14s linear infinite;
}

.sun-float-layer {
  animation: sun-drift 2.4s ease-in-out 140ms infinite alternate;
}

.moon-float-layer {
  animation: moon-drift 2.6s ease-in-out 140ms infinite alternate;
}

@keyframes veil-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes veil-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

@keyframes sky-crossfade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes aura-bloom {
  from {
    opacity: 0;
    transform: translate3d(-50%, -50%, 0) scale(0.65);
  }
  to {
    opacity: 1;
    transform: translate3d(-50%, -50%, 0) scale(1);
  }
}

@keyframes aura-breathe {
  from {
    opacity: 1;
    transform: scale(1);
  }
  to {
    opacity: 0.92;
    transform: scale(1.06);
  }
}

@keyframes orbit-arc-set {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(52deg);
  }
}

@keyframes fade-scale-out {
  from {
    opacity: 1;
    transform: scale(1);
  }
  to {
    opacity: 0;
    transform: scale(0.76);
  }
}

@keyframes orbit-arc-rise {
  from {
    transform: rotate(-52deg);
  }
  to {
    transform: rotate(0deg);
  }
}

@keyframes fade-scale-in {
  from {
    opacity: 0;
    transform: scale(0.76);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

@keyframes rays-retract {
  from {
    transform: scale(1);
  }
  to {
    transform: scale(0.75);
  }
}

@keyframes rays-spin-out {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(42deg);
  }
}

@keyframes rays-bloom {
  from {
    transform: scale(0.74);
  }
  to {
    transform: scale(1);
  }
}

@keyframes rays-spin-in {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

@keyframes sun-drift {
  from {
    transform: translate3d(0, 4px, 0);
  }
  to {
    transform: translate3d(0, -3px, 0);
  }
}

@keyframes moon-drift {
  from {
    transform: translate3d(0, 5px, 0) rotate(-10deg);
  }
  to {
    transform: translate3d(0, -4px, 0) rotate(6deg);
  }
}

@keyframes star-in {
  from {
    opacity: 0;
    transform: translate3d(-50%, -50%, 0) scale(0.2);
  }
  to {
    opacity: 1;
    transform: translate3d(-50%, -50%, 0) scale(1);
  }
}

@keyframes star-pulse {
  from {
    opacity: 0.72;
    transform: scale(0.88);
  }
  to {
    opacity: 1;
    transform: scale(1.06);
  }
}

@media (max-width: 640px) {
  .celestial-stage {
    width: 144px;
    height: 144px;
  }

  .celestial-aura {
    width: 210px;
    height: 210px;
  }
}
</style>
