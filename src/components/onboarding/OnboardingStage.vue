<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import AppLogo from '@/components/ui/AppLogo.vue';
import { isRtlLocale } from '@/i18n';
import { useSettingsStore } from '@/stores/settings';
import { BRAND_COLOR_OPTIONS } from '@/styles/themes';

const props = defineProps<{
  progress: number;
  activeScene: number;
}>();

const { t } = useI18n();
const settingsStore = useSettingsStore();

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

const p = computed(() => Math.max(0, Math.min(5, props.progress)));
const isRtl = computed(() => isRtlLocale(settingsStore.language));

function sceneOpacity(index: number): number {
  return 1 - smoothstep(0.16, 0.84, Math.abs(p.value - index));
}

function makeFloatStyle(index: number, interactive = false) {
  const delta = p.value - index;
  const dist = Math.abs(delta);
  const opacity = 1 - smoothstep(0.16, 0.84, dist);
  const dir = isRtl.value ? -1 : 1;
  const tx = dir * -delta * 46;
  const scale = 1 - Math.min(0.1, dist * 0.1);
  return {
    opacity,
    transform: `translate3d(${tx}px, 0, 0) scale(${scale})`,
    pointerEvents: interactive && opacity > 0.45 ? ('auto' as const) : ('none' as const),
  };
}

/** 呼吸光环仅在第 1 幕 (Scene 0) 显现，第 2–6 幕平滑隐藏 */
const haloStyle = computed(() => {
  const fade = smoothstep(0.12, 0.82, p.value);
  return {
    opacity: 1 - fade,
    transform: `scale(${lerp(1, 1.14, fade)})`,
  };
});

/** Scene 0 品牌主 Logo：向第 2 幕卡片顶栏角滑落并融入 */
const introLogoStyle = computed(() => {
  const leave = smoothstep(0.08, 0.78, p.value);
  const dir = isRtl.value ? -1 : 1;
  const x = lerp(0, dir * -88, leave);
  const y = lerp(0, -68, leave);
  const scale = lerp(1, 0.34, leave);
  return {
    opacity: sceneOpacity(0),
    transform: `translate3d(${x}px, ${y}px, 0) scale(${scale})`,
  };
});

const timetableStyle = computed(() => makeFloatStyle(1));
const campusStyle = computed(() => makeFloatStyle(2));
const coupleStyle = computed(() => makeFloatStyle(3, true));
const dutyStyle = computed(() => makeFloatStyle(4));
const trustStyle = computed(() => makeFloatStyle(5));
</script>

<template>
  <div
    class="ob-stage"
    :aria-label="t('onboarding.stageAria')"
    role="img"
  >
    <!-- 连续环境光晕 -->
    <div class="ob-stage-glow" :style="haloStyle" aria-hidden="true">
      <div class="ob-ring ob-ring-outer" />
      <div class="ob-ring ob-ring-inner" />
    </div>

    <!-- Scene 0: 居中品牌染色 Logo -->
    <div class="ob-intro-logo" :style="introLogoStyle" aria-hidden="true">
      <AppLogo :width="84" :height="73" />
    </div>

    <!-- Scene 1: 立体悬浮三列彩块周课表卡 -->
    <div class="ob-float-scene" :style="timetableStyle">
      <div class="ob-tt-float-card glass-panel">
        <div class="ob-tt-head" aria-hidden="true">
          <span class="ob-tt-mini-logo">
            <AppLogo :width="21" :height="18" />
          </span>
          <div class="ob-tt-days">
            <span class="ob-tt-day-dot is-active" />
            <span class="ob-tt-day-dot" />
            <span class="ob-tt-day-dot" />
          </div>
        </div>

        <div class="ob-tt-columns">
          <div class="ob-tt-col">
            <div class="ob-tt-pill tone-brand flex-tall">
              <strong class="ob-tt-name">{{ t('onboarding.stage.course1') }}</strong>
              <span class="ob-tt-loc num">{{ t('onboarding.stage.course1Room') }}</span>
            </div>
            <div class="ob-tt-ghost flex-short" aria-hidden="true" />
          </div>

          <div class="ob-tt-col">
            <div class="ob-tt-ghost flex-short" aria-hidden="true" />
            <div class="ob-tt-pill tone-sky flex-tall">
              <strong class="ob-tt-name">{{ t('onboarding.stage.course2') }}</strong>
              <span class="ob-tt-loc num">{{ t('onboarding.stage.course2Room') }}</span>
            </div>
          </div>

          <div class="ob-tt-col">
            <div class="ob-tt-pill tone-amber flex-mid">
              <strong class="ob-tt-name">{{ t('onboarding.stage.course3') }}</strong>
              <span class="ob-tt-loc num">{{ t('onboarding.stage.course3Room') }}</span>
            </div>
            <div class="ob-tt-ghost flex-mid-short" aria-hidden="true" />
          </div>
        </div>
      </div>
    </div>

    <!-- Scene 2: 无外框三件套悬浮微件 (成绩圆环 + 考试倒计时 + 实时空教室) -->
    <div class="ob-float-scene" :style="campusStyle" aria-hidden="true">
      <div class="ob-widgets-stage">
        <div class="ob-widgets-top">
          <div class="ob-mini-widget glass-panel is-gpa">
            <div class="ob-gpa-ring">
              <svg viewBox="0 0 64 64" class="ob-gpa-svg">
                <circle cx="32" cy="32" r="25" class="ob-gpa-track" />
                <circle
                  cx="32"
                  cy="32"
                  r="25"
                  class="ob-gpa-arc"
                  stroke-dasharray="157"
                  stroke-dashoffset="20"
                />
              </svg>
              <strong class="ob-gpa-val num">3.92</strong>
            </div>
            <span class="ob-widget-label">{{ t('onboarding.stage.gradesLabel') }}</span>
          </div>

          <div class="ob-mini-widget glass-panel is-exam">
            <span class="ob-exam-ico">
              <i class="ri-calendar-check-line" />
            </span>
            <div class="ob-exam-meta">
              <span class="ob-widget-label">{{ t('onboarding.stage.examsLabel') }}</span>
              <strong class="ob-exam-val num">{{ t('onboarding.stage.examsValue') }}</strong>
            </div>
          </div>
        </div>

        <div class="ob-room-bar glass-panel">
          <div class="ob-room-left">
            <span class="ob-live-dot" />
            <span class="ob-room-label">{{ t('onboarding.stage.roomsLabel') }}</span>
          </div>
          <span class="ob-room-badge num">{{ t('onboarding.stage.roomsValue') }}</span>
        </div>
      </div>
    </div>

    <!-- Scene 3: 双倾斜情侣浮卡 + 底部玻璃 7 色试色坞 -->
    <div class="ob-float-scene" :style="coupleStyle">
      <div class="ob-couple-stage">
        <div class="ob-couple-cards">
          <div class="ob-cp-card glass-panel is-me">
            <span class="ob-cp-role">{{ t('onboarding.stage.meLabel') }}</span>
            <div class="ob-cp-class">
              <strong class="ob-cp-course">{{ t('onboarding.stage.course1') }}</strong>
              <span class="ob-cp-room num">{{ t('onboarding.stage.course1Room') }}</span>
            </div>
          </div>

          <div class="ob-cp-card glass-panel is-ta">
            <span class="ob-cp-role">{{ t('onboarding.stage.partnerLabel') }}</span>
            <div class="ob-cp-class">
              <strong class="ob-cp-course">{{ t('onboarding.stage.course2') }}</strong>
              <span class="ob-cp-room num">{{ t('onboarding.stage.course2Room') }}</span>
            </div>
          </div>

          <span class="ob-float-heart" aria-hidden="true">
            <i class="ri-heart-3-fill" />
          </span>
        </div>

        <div class="ob-glass-dock glass-panel" role="group" :aria-label="t('onboarding.stageAria')">
          <button
            v-for="color in BRAND_COLOR_OPTIONS"
            :key="color.key"
            type="button"
            class="ob-swatch"
            :class="{ active: settingsStore.color === color.key }"
            :style="{ backgroundColor: color.hex }"
            :aria-label="color.key"
            @click="settingsStore.setColor(color.key)"
          />
        </div>
      </div>
    </div>

    <!-- Scene 4: 悬浮扫描 QR 卡 + 团队可用点阵看板 -->
    <div class="ob-float-scene" :style="dutyStyle" aria-hidden="true">
      <div class="ob-duty-stage">
        <div class="ob-qr-float glass-panel">
          <div class="ob-qr-visual">
            <svg viewBox="0 0 64 64" class="ob-qr-svg" fill="currentColor">
              <rect x="6" y="6" width="20" height="20" rx="5" fill="none" stroke="currentColor" stroke-width="4" />
              <rect x="13" y="13" width="6" height="6" rx="1.5" />
              <rect x="38" y="6" width="20" height="20" rx="5" fill="none" stroke="currentColor" stroke-width="4" />
              <rect x="45" y="13" width="6" height="6" rx="1.5" />
              <rect x="6" y="38" width="20" height="20" rx="5" fill="none" stroke="currentColor" stroke-width="4" />
              <rect x="13" y="45" width="6" height="6" rx="1.5" />
              <rect x="34" y="34" width="6" height="6" rx="1.5" />
              <rect x="44" y="34" width="6" height="6" rx="1.5" />
              <rect x="52" y="42" width="6" height="6" rx="1.5" />
              <rect x="36" y="46" width="10" height="10" rx="2.5" />
              <rect x="50" y="52" width="8" height="6" rx="1.5" />
            </svg>
            <span class="ob-qr-scan-beam" />
          </div>
          <span class="ob-qr-label">{{ t('onboarding.stage.dutyQrBadge') }}</span>
        </div>

        <div class="ob-team-board glass-panel">
          <div class="ob-team-avatars">
            <span class="ob-avatar av-1" />
            <span class="ob-avatar av-2" />
            <span class="ob-avatar av-3" />
            <span class="ob-avatar av-4" />
          </div>

          <div class="ob-team-rows">
            <div class="ob-team-slot">
              <div class="ob-team-slot-top">
                <span class="ob-team-time num">{{ t('onboarding.stage.dutySlot1Time') }}</span>
                <span class="ob-team-badge num">{{ t('onboarding.stage.dutySlot1Count') }}</span>
              </div>
              <div class="ob-team-dots">
                <span class="ob-avail-dot is-on" />
                <span class="ob-avail-dot is-on" />
                <span class="ob-avail-dot is-on" />
                <span class="ob-avail-dot" />
              </div>
            </div>

            <div class="ob-team-slot">
              <div class="ob-team-slot-top">
                <span class="ob-team-time num">{{ t('onboarding.stage.dutySlot2Time') }}</span>
                <span class="ob-team-badge num">{{ t('onboarding.stage.dutySlot2Count') }}</span>
              </div>
              <div class="ob-team-dots">
                <span class="ob-avail-dot is-on" />
                <span class="ob-avail-dot is-on" />
                <span class="ob-avail-dot is-on" />
                <span class="ob-avail-dot is-on" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Scene 5: 液态玻璃质感应用宝石图标 + 认证对勾 -->
    <div class="ob-float-scene" :style="trustStyle" aria-hidden="true">
      <div class="ob-trust-stage">
        <div class="ob-gem-halo" />
        <div class="ob-gem-wrap">
          <div class="ob-app-gem">
            <AppLogo :width="68" :height="59" />
          </div>
          <span class="ob-gem-check">
            <i class="ri-check-line" />
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ob-stage {
  position: relative;
  width: min(350px, 100%);
  height: min(304px, 39vh);
  min-height: 248px;
  display: flex;
  align-items: center;
  justify-content: center;
  user-select: none;
  contain: layout style;
}

.ob-stage-glow {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  will-change: transform, opacity;
}

.ob-ring {
  position: absolute;
  border-radius: 50%;
  border: 1px solid color-mix(in srgb, var(--brand) 22%, transparent);
}

.ob-ring-outer {
  width: 214px;
  height: 214px;
  background: radial-gradient(
    circle,
    color-mix(in srgb, var(--brand) 18%, transparent) 0%,
    transparent 68%
  );
  animation: obBreathe 6s ease-in-out infinite;
}

.ob-ring-inner {
  width: 152px;
  height: 152px;
  border-style: dashed;
  border-color: color-mix(in srgb, var(--brand) 30%, transparent);
  animation: obSpinSlow 24s linear infinite;
}

.ob-intro-logo {
  position: absolute;
  z-index: 4;
  width: 84px;
  height: 73px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--brand);
  pointer-events: none;
  filter: drop-shadow(0 14px 28px color-mix(in srgb, var(--brand) 34%, transparent));
  transition: color 0.25s ease;
  will-change: transform, opacity;
}

.ob-float-scene {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  will-change: transform, opacity;
}

.ob-tt-float-card,
.ob-mini-widget,
.ob-room-bar,
.ob-cp-card,
.ob-glass-dock,
.ob-qr-float,
.ob-team-board {
  border: 1px solid var(--border);
  background: var(--surface-card);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-shadow:
    0 20px 44px rgba(15, 23, 42, 0.11),
    inset 0 1px 0 rgba(255, 255, 255, 0.45);
}

[data-theme='dark'] .ob-tt-float-card,
[data-theme='dark'] .ob-mini-widget,
[data-theme='dark'] .ob-room-bar,
[data-theme='dark'] .ob-cp-card,
[data-theme='dark'] .ob-glass-dock,
[data-theme='dark'] .ob-qr-float,
[data-theme='dark'] .ob-team-board {
  box-shadow:
    0 22px 48px rgba(0, 0, 0, 0.36),
    inset 0 1px 0 rgba(255, 255, 255, 0.12);
}

/* ---------- Scene 1: 悬浮三列彩块周课表 ---------- */
.ob-tt-float-card {
  width: 296px;
  height: 210px;
  border-radius: 24px;
  padding: 14px 15px 15px;
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.ob-tt-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ob-tt-mini-logo {
  display: inline-flex;
  color: var(--brand);
  filter: drop-shadow(0 4px 10px color-mix(in srgb, var(--brand) 28%, transparent));
}

.ob-tt-days {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.ob-tt-day-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--border-strong);
}

.ob-tt-day-dot.is-active {
  width: 18px;
  background: var(--brand);
}

.ob-tt-columns {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.ob-tt-col {
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}

.ob-tt-pill {
  border-radius: 14px;
  padding: 10px 9px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-width: 0;
  border: 1px solid rgba(255, 255, 255, 0.32);
}

.ob-tt-pill.tone-brand {
  background: linear-gradient(
    155deg,
    color-mix(in srgb, var(--brand) 24%, transparent),
    color-mix(in srgb, var(--brand) 10%, transparent)
  );
}

.ob-tt-pill.tone-sky {
  background: linear-gradient(155deg, rgba(56, 189, 248, 0.24), rgba(56, 189, 248, 0.1));
}

.ob-tt-pill.tone-amber {
  background: linear-gradient(155deg, rgba(245, 158, 11, 0.24), rgba(245, 158, 11, 0.1));
}

.ob-tt-ghost {
  border-radius: 12px;
  background: var(--surface-soft);
  border: 1px solid var(--border);
  opacity: 0.72;
}

.flex-tall {
  flex: 1.55 1 0;
}

.flex-short {
  flex: 0.45 1 0;
}

.flex-mid {
  flex: 1.3 1 0;
}

.flex-mid-short {
  flex: 0.7 1 0;
}

.ob-tt-name {
  font-size: 12px;
  font-weight: 700;
  line-height: 1.25;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ob-tt-loc {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text-2);
}

/* ---------- Scene 2: 无外框三件套悬浮微件 ---------- */
.ob-widgets-stage {
  width: 304px;
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.ob-widgets-top {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 11px;
}

.ob-mini-widget {
  border-radius: 22px;
  padding: 15px 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-align: center;
}

.ob-gpa-ring {
  position: relative;
  width: 68px;
  height: 68px;
  display: grid;
  place-items: center;
}

.ob-gpa-svg {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}

.ob-gpa-track {
  fill: none;
  stroke: var(--surface-soft);
  stroke-width: 5.5;
}

.ob-gpa-arc {
  fill: none;
  stroke: var(--brand);
  stroke-width: 5.5;
  stroke-linecap: round;
}

.ob-gpa-val {
  position: absolute;
  font-size: 16px;
  font-weight: 800;
  color: var(--text-1);
}

.ob-exam-ico {
  width: 42px;
  height: 42px;
  border-radius: 14px;
  background: rgba(16, 185, 129, 0.16);
  color: #10b981;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
}

.ob-exam-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ob-exam-val {
  font-size: 19px;
  font-weight: 800;
  color: var(--text-1);
}

.ob-widget-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-2);
}

.ob-room-bar {
  border-radius: 18px;
  padding: 12px 15px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.ob-room-left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.ob-live-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #10b981;
  box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.2);
}

.ob-room-label {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-1);
}

.ob-room-badge {
  padding: 4px 11px;
  border-radius: 999px;
  background: rgba(245, 158, 11, 0.16);
  color: #d97706;
  font-size: 12.5px;
  font-weight: 800;
}

[data-theme='dark'] .ob-room-badge {
  color: #fbbf24;
}

/* ---------- Scene 3: 双倾斜悬浮卡 + 玻璃试色坞 ---------- */
.ob-couple-stage {
  width: 314px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
}

.ob-couple-cards {
  position: relative;
  width: 100%;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  padding: 4px 2px;
}

.ob-cp-card {
  border-radius: 22px;
  padding: 14px 13px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.ob-cp-card.is-me {
  transform: rotate(-3.5deg) translateY(-2px);
  background: linear-gradient(155deg, var(--brand-softer), var(--surface-card));
  border-color: var(--brand-border);
}

.ob-cp-card.is-ta {
  transform: rotate(3.5deg) translateY(4px);
  background: linear-gradient(155deg, rgba(244, 114, 182, 0.14), var(--surface-card));
  border-color: rgba(244, 114, 182, 0.34);
}

.ob-cp-role {
  align-self: flex-start;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
}

.is-me .ob-cp-role {
  background: var(--brand-soft);
  color: var(--brand-ink);
}

.is-ta .ob-cp-role {
  background: rgba(244, 114, 182, 0.2);
  color: #db2777;
}

[data-theme='dark'] .is-ta .ob-cp-role {
  color: #f472b6;
}

.ob-cp-class {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.ob-cp-course {
  font-size: 14px;
  font-weight: 700;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ob-cp-room {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-2);
}

.ob-float-heart {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 5;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: linear-gradient(145deg, #fb7185 0%, #f43f5e 100%);
  border: 3px solid #ffffff;
  box-shadow: 0 10px 22px rgba(244, 63, 94, 0.32);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  transform: translate(-50%, -50%);
  animation: obHeartbeat 1.8s ease-in-out infinite;
}

[data-theme='dark'] .ob-float-heart {
  border-color: #1a2230;
}

.ob-glass-dock {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 8px 13px;
  border-radius: 999px;
}

.ob-swatch {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.85);
  cursor: pointer;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}

.ob-swatch:hover {
  transform: scale(1.16);
}

.ob-swatch.active {
  transform: scale(1.22);
  box-shadow: 0 0 0 2px var(--surface-card), 0 0 0 4px var(--brand);
}

/* ---------- Scene 4: 悬浮扫码卡 + 团队空课点阵看板 ---------- */
.ob-duty-stage {
  width: 322px;
  display: grid;
  grid-template-columns: 108px minmax(0, 1fr);
  align-items: center;
  gap: 12px;
}

.ob-qr-float {
  border-radius: 22px;
  padding: 14px 10px 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 9px;
  transform: rotate(-3deg);
  text-align: center;
}

.ob-qr-visual {
  position: relative;
  width: 64px;
  height: 64px;
  padding: 5px;
  border-radius: 14px;
  background: var(--brand-softer);
  color: var(--brand);
  overflow: hidden;
}

.ob-qr-svg {
  width: 100%;
  height: 100%;
}

.ob-qr-scan-beam {
  position: absolute;
  left: 4px;
  right: 4px;
  height: 2px;
  border-radius: 999px;
  background: var(--brand);
  box-shadow: 0 0 8px var(--brand);
  animation: obScanSweep 2.4s ease-in-out infinite;
}

.ob-qr-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--text-1);
  line-height: 1.25;
}

.ob-team-board {
  border-radius: 22px;
  padding: 13px 13px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.ob-team-avatars {
  display: flex;
  align-items: center;
  padding-inline-start: 4px;
}

.ob-avatar {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid var(--surface-card);
  margin-inline-start: -5px;
}

.ob-avatar:first-child {
  margin-inline-start: 0;
}

.av-1 {
  background: var(--brand);
}

.av-2 {
  background: #38bdf8;
}

.av-3 {
  background: #f59e0b;
}

.av-4 {
  background: #f472b6;
}

.ob-team-rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ob-team-slot {
  border-radius: 13px;
  padding: 8px 10px;
  background: var(--surface-soft);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ob-team-slot-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.ob-team-time {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ob-team-badge {
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.16);
  color: #10b981;
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
  flex-shrink: 0;
}

.ob-team-dots {
  display: flex;
  align-items: center;
  gap: 5px;
}

.ob-avail-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--border-strong);
}

.ob-avail-dot.is-on {
  background: #10b981;
}

/* ---------- Scene 5: 液态玻璃质感应用宝石图标 ---------- */
.ob-trust-stage {
  position: relative;
  width: 210px;
  height: 210px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ob-gem-halo {
  position: absolute;
  width: 174px;
  height: 174px;
  border-radius: 50px;
  background: color-mix(in srgb, var(--brand) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--brand) 28%, transparent);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  transform: rotate(8deg);
}

.ob-gem-wrap {
  position: relative;
  z-index: 2;
  width: 124px;
  height: 124px;
}

.ob-app-gem {
  position: relative;
  width: 124px;
  height: 124px;
  border-radius: 36px;
  background: linear-gradient(
    145deg,
    color-mix(in srgb, var(--brand) 88%, #ffffff 22%) 0%,
    var(--brand) 100%
  );
  color: #ffffff;
  border: 1px solid rgba(255, 255, 255, 0.36);
  box-shadow:
    0 24px 54px color-mix(in srgb, var(--brand) 38%, transparent),
    inset 0 1px 0 rgba(255, 255, 255, 0.48);
  display: grid;
  place-items: center;
  overflow: hidden;
}

.ob-app-gem::after {
  content: '';
  position: absolute;
  top: -30%;
  bottom: -30%;
  left: 0;
  width: 72%;
  pointer-events: none;
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0) 0%,
    rgba(255, 255, 255, 0.14) 30%,
    rgba(255, 255, 255, 0.56) 50%,
    rgba(255, 255, 255, 0.12) 70%,
    rgba(255, 255, 255, 0) 100%
  );
  transform: translate3d(-170%, 0, 0) skewX(-26deg);
  animation: obGemSheen 3.2s cubic-bezier(0.32, 0, 0.16, 1) infinite;
}

.ob-gem-check {
  position: absolute;
  bottom: -6px;
  inset-inline-end: -6px;
  z-index: 3;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: #10b981;
  color: #ffffff;
  border: 3px solid var(--surface-card);
  box-shadow: 0 8px 18px rgba(16, 185, 129, 0.36);
  display: grid;
  place-items: center;
  font-size: 19px;
  font-weight: 700;
}

@keyframes obBreathe {
  0%, 100% {
    transform: scale(0.96);
    opacity: 0.72;
  }
  50% {
    transform: scale(1.04);
    opacity: 1;
  }
}

@keyframes obSpinSlow {
  to {
    transform: rotate(360deg);
  }
}

@keyframes obHeartbeat {
  0%, 100% {
    transform: translate(-50%, -50%) scale(1);
  }
  25% {
    transform: translate(-50%, -50%) scale(1.14);
  }
  45% {
    transform: translate(-50%, -50%) scale(1);
  }
  65% {
    transform: translate(-50%, -50%) scale(1.09);
  }
}

@keyframes obScanSweep {
  0%, 100% {
    top: 8px;
    opacity: 0.45;
  }
  50% {
    top: 52px;
    opacity: 1;
  }
}

@keyframes obGemSheen {
  0% {
    transform: translate3d(-170%, 0, 0) skewX(-26deg);
    opacity: 0.72;
  }
  18% {
    opacity: 1;
  }
  40%,
  100% {
    transform: translate3d(220%, 0, 0) skewX(-26deg);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ob-ring-outer,
  .ob-ring-inner,
  .ob-float-heart,
  .ob-qr-scan-beam,
  .ob-app-gem::after {
    animation: none;
  }
}
</style>
