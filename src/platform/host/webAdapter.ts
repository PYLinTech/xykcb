import type {
  HostAdapter,
  HostCapabilities,
  PickFileResult,
  PickImageResult,
  SaveFileOptions,
  SaveFileResult,
  ScanQrResult,
} from './types';

const WEB_CAPS: HostCapabilities = {
  openAppSettings: false,
  nativeSaveFile: false,
  nativePickImage: false,
  nativePickFile: false,
  nativeScanQr: false,
  shareTimeline: false,
  stayInShellOnRevoke: false,
};

const CONSENT_REVOKE_WEB_URL = 'https://www.pylin.cn/xykcb/';
const BATCH_DOWNLOAD_STEP_MS = 180;
const WEB_OBJECT_URL_REVOKE_MS = 1000;

/**
 * Triggers a browser download for a Blob via a transient anchor element.
 */
export async function downloadBlobViaAnchor(
  blob: Blob,
  filename: string,
  options: { revokeDelayMs: number; delayMs: number }
): Promise<boolean> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return false;
  }
  if (options.delayMs > 0) {
    await new Promise<void>((resolve) => setTimeout(resolve, options.delayMs));
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    return true;
  } catch {
    return false;
  } finally {
    setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, options.revokeDelayMs);
  }
}

export function createWebAdapter(): HostAdapter {
  return {
    env: 'web',
    capabilities: WEB_CAPS,
    init() {},
    syncAppearance() {},
    async saveFile(
      blob: Blob,
      filename: string,
      options: SaveFileOptions
    ): Promise<SaveFileResult> {
      const delayMs = Math.max(0, options.batchIndex ?? 0) * BATCH_DOWNLOAD_STEP_MS;
      const ok = await downloadBlobViaAnchor(blob, filename, {
        revokeDelayMs: WEB_OBJECT_URL_REVOKE_MS,
        delayMs,
      });
      return { ok, handledByHost: false };
    },
    pickImage(): Promise<PickImageResult> {
      return Promise.resolve({ status: 'unsupported' });
    },
    pickFile(): Promise<PickFileResult> {
      return Promise.resolve({ status: 'unsupported' });
    },
    scanQr(): Promise<ScanQrResult> {
      return Promise.resolve({ status: 'unsupported' });
    },
    openShareTimeline(): Promise<boolean> {
      return Promise.resolve(false);
    },
    openAppSettings() {
      return false;
    },
    checkAppUpdate() {
      return false;
    },
    joinQQGroup() {
      return false;
    },
    getAppInfo() {
      return null;
    },
    navigateAfterConsentRevoked() {
      window.location.href = CONSENT_REVOKE_WEB_URL;
    },
  };
}
