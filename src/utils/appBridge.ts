export interface XykcbAppInfo {
  platform: string;
  versionName: string;
  versionCode: number;
  packageName: string;
}

export interface XykcbAppBridge {
  isApp: boolean;
  platform: string;
  versionName: string;
  versionCode: number;
  packageName: string;
  openSettings: () => boolean;
  checkUpdate: () => boolean;
  getAppInfo: () => XykcbAppInfo;
}

/**
 * Returns the injected native Android/desktop shell bridge when running inside
 * the official app wrapper, or `null` in standard web / mini-program environments.
 */
export function getAppBridge(): XykcbAppBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.XYKCBApp;
  return bridge && bridge.isApp === true ? bridge : null;
}
