import { bindHardwareBack } from '@/utils/escapeStack';
import type {
  HostAdapter,
  HostCapabilities,
  PickImageResult,
  SaveFileOptions,
  SaveFileResult,
  ScanQrResult,
  XykcbAppBridge,
  XykcbAppInfo,
} from './types';
import { downloadBlobViaAnchor } from './webAdapter';

const BATCH_DOWNLOAD_STEP_MS = 180;
const APP_OBJECT_URL_REVOKE_MS = 4000;

function getNativeBridge(): XykcbAppBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.XYKCBApp;
  return bridge && bridge.isApp === true ? bridge : null;
}

export function createAppAdapter(): HostAdapter {
  return {
    env: 'app',
    get capabilities(): HostCapabilities {
      return {
        openAppSettings: Boolean(getNativeBridge()),
        nativeSaveFile: false,
        nativePickImage: false,
        nativeScanQr: false,
        shareTimeline: false,
        stayInShellOnRevoke: true,
      };
    },
    init() {
      bindHardwareBack();
    },
    syncAppearance() {},
    async saveFile(
      blob: Blob,
      filename: string,
      options: SaveFileOptions
    ): Promise<SaveFileResult> {
      const delayMs = Math.max(0, options.batchIndex ?? 0) * BATCH_DOWNLOAD_STEP_MS;
      const ok = await downloadBlobViaAnchor(blob, filename, {
        revokeDelayMs: APP_OBJECT_URL_REVOKE_MS,
        delayMs,
      });
      return { ok, handledByHost: ok && Boolean(getNativeBridge()) };
    },
    pickImage(): Promise<PickImageResult> {
      return Promise.resolve({ status: 'unsupported' });
    },
    scanQr(): Promise<ScanQrResult> {
      return Promise.resolve({ status: 'unsupported' });
    },
    openShareTimeline(): Promise<boolean> {
      return Promise.resolve(false);
    },
    openAppSettings(): boolean {
      return getNativeBridge()?.openSettings() ?? false;
    },
    checkAppUpdate(): boolean {
      return getNativeBridge()?.checkUpdate() ?? false;
    },
    getAppInfo(): XykcbAppInfo | null {
      return getNativeBridge()?.getAppInfo() ?? null;
    },
    navigateAfterConsentRevoked() {
      window.location.replace('/onboarding');
    },
  };
}
