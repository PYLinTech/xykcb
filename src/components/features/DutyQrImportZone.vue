<script lang="ts">
import type { DetectedBarcode } from 'vue-qrcode-reader';

type QrReaderModule = typeof import('vue-qrcode-reader');

let cachedQrReaderMod: QrReaderModule | null = null;
let qrReaderPromise: Promise<QrReaderModule> | null = null;
let zxingConfigured = false;

function loadQrReader(): Promise<QrReaderModule> {
  if (cachedQrReaderMod) {
    return Promise.resolve(cachedQrReaderMod);
  }
  if (!qrReaderPromise) {
    qrReaderPromise = import('vue-qrcode-reader')
      .then((mod) => {
        if (!zxingConfigured) {
          zxingConfigured = true;
          // Route ZXing WASM loading to locally bundled public/wasm/zxing_reader.wasm so decoding works offline.
          mod.setZXingModuleOverrides({
            locateFile: (path: string, prefix: string) =>
              path.endsWith('.wasm')
                ? `${import.meta.env.BASE_URL}wasm/${path}`
                : `${prefix}${path}`,
          });
        }
        cachedQrReaderMod = mod;
        return mod;
      })
      .catch((err) => {
        qrReaderPromise = null;
        throw err;
      });
  }
  return qrReaderPromise;
}

export function preloadDutyQrReader(): Promise<void> {
  return loadQrReader()
    .then(() => undefined)
    .catch(() => undefined);
}
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef } from 'vue';
import { pauseBackdropTemporarily } from '@/composables/useAnimationPause';
import { hostBridge } from '@/platform/host';

const QR_IMAGE_ACCEPT =
  'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif';

defineProps<{
  hint: string;
}>();

const emit = defineEmits<{
  detect: [rawValues: string[]];
  error: [];
}>();

const nativeScanQr = computed(() => hostBridge.capabilities.nativeScanQr);
const qrReaderMod = shallowRef<QrReaderModule | null>(cachedQrReaderMod);
const isDragOver = ref(false);
const zoneContainerRef = ref<HTMLElement | null>(null);

onMounted(() => {
  if (!nativeScanQr.value && !qrReaderMod.value) {
    void loadQrReader()
      .then((mod) => {
        qrReaderMod.value = mod;
      })
      .catch(() => undefined);
  }
});

function handleQrDetect(detectedCodes: DetectedBarcode[]): void {
  if (!detectedCodes || detectedCodes.length === 0) {
    emit('error');
    return;
  }
  emit(
    'detect',
    detectedCodes.map((c) => c.rawValue)
  );
}

function handleCaptureChange(event: Event): void {
  const input = event.target as HTMLInputElement | null;
  if (!input) return;
  window.setTimeout(() => {
    input.value = '';
  }, 0);
}

function handleWebTriggerClick(): void {
  pauseBackdropTemporarily(450);
}

async function handlePendingWebClick(): Promise<void> {
  pauseBackdropTemporarily(450);
  try {
    const mod = await loadQrReader();
    qrReaderMod.value = mod;
    await nextTick();
    const input = zoneContainerRef.value?.querySelector<HTMLInputElement>('input[type="file"]');
    input?.click();
  } catch {
    emit('error');
  }
}

async function handleNativeScan(): Promise<void> {
  const res = await hostBridge.scanQr();
  if (res.status === 'ok') {
    emit('detect', [res.rawValue]);
  } else if (res.status === 'error') {
    emit('error');
  }
}
</script>

<template>
  <div v-if="nativeScanQr" class="duty-drop-zone">
    <button type="button" class="duty-drop-trigger" @click="handleNativeScan">
      <i class="ri-qr-scan-2-line duty-drop-ico" aria-hidden="true"></i>
      <span class="duty-drop-hint">{{ hint }}</span>
    </button>
  </div>
  <div v-else ref="zoneContainerRef" class="duty-drop-host">
    <component
      :is="qrReaderMod.QrcodeDropZone"
      v-if="qrReaderMod"
      :formats="['qr_code']"
      class="duty-drop-zone"
      :class="{ 'is-dragover': isDragOver }"
      @detect="handleQrDetect"
      @dragover="isDragOver = $event"
      @error="emit('error')"
    >
      <label class="duty-drop-trigger" @click="handleWebTriggerClick">
        <i class="ri-qr-scan-2-line duty-drop-ico" aria-hidden="true"></i>
        <span class="duty-drop-hint">{{ hint }}</span>
        <component
          :is="qrReaderMod.QrcodeCapture"
          class="sr-only-input"
          :accept="QR_IMAGE_ACCEPT"
          :capture="undefined"
          :formats="['qr_code']"
          @detect="handleQrDetect"
          @change="handleCaptureChange"
        />
      </label>
    </component>
    <div v-else class="duty-drop-zone">
      <button type="button" class="duty-drop-trigger" @click="handlePendingWebClick">
        <i class="ri-qr-scan-2-line duty-drop-ico" aria-hidden="true"></i>
        <span class="duty-drop-hint">{{ hint }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.duty-drop-host,
.duty-drop-zone {
  width: 100%;
}

.duty-drop-trigger {
  position: relative;
  width: 100%;
  min-height: 112px;
  padding: 18px 16px;
  border-radius: 12px;
  border: 1px dashed var(--border-strong);
  background: transparent;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-align: center;
  cursor: pointer;
  overflow: hidden;
  transition: border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease;
}

.duty-drop-trigger:hover,
.duty-drop-zone.is-dragover .duty-drop-trigger {
  border-color: var(--brand);
  background: var(--brand-softer);
}

.duty-drop-zone.is-dragover .duty-drop-trigger {
  box-shadow: 0 0 0 2px var(--brand-soft);
}

.duty-drop-ico,
.duty-drop-hint {
  pointer-events: none;
}

.duty-drop-ico {
  font-size: 24px;
  color: var(--brand-ink);
}

.duty-drop-hint {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-1);
}

.sr-only-input {
  position: absolute;
  top: 0;
  left: 0;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: 0;
  border: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  pointer-events: none;
}
</style>
