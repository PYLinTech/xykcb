export type RuntimeEnv = 'app' | 'miniprogram' | 'web';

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
  joinQQGroup?: (groupKey: string, groupNumber?: string) => boolean;
  getAppInfo: () => XykcbAppInfo;
  syncAppearance?: (themeMode: string, brandHex: string, language: string) => void;
}

export interface HostAppearancePayload {
  language: string;
  themeMode: 'light' | 'dark' | 'system';
  effectiveDark: boolean;
  brandHex: string;
  title: string;
  animated: boolean;
}

export type SaveFileKind = 'document' | 'image';

export interface SaveFileOptions {
  kind: SaveFileKind;
  batchIndex?: number;
}

export interface RuntimeSaveResult {
  ok: boolean;
  action?: string;
  reason?: string;
}

export interface SaveFileResult extends RuntimeSaveResult {
  handledByHost: boolean;
}

export type PickImageResult =
  | { status: 'ok'; file: File }
  | { status: 'cancel' }
  | { status: 'unsupported' }
  | { status: 'error'; message: string };

export interface PickFileOptions {
  maxBytes?: number;
  extensions?: string[];
}

export type PickFileResult =
  | { status: 'ok'; file: File }
  | { status: 'cancel' }
  | { status: 'unsupported' }
  | { status: 'error'; message: string };

export type ScanQrResult =
  | { status: 'ok'; rawValue: string }
  | { status: 'cancel' }
  | { status: 'unsupported' }
  | { status: 'error'; message: string };

export interface BridgeSessionConfig {
  roomId: string;
  token: string;
  wsUrl: string;
  sessionKey: string;
  closeToken?: string;
}

export interface HostCapabilities {
  readonly openAppSettings: boolean;
  readonly nativeSaveFile: boolean;
  readonly nativePickImage: boolean;
  readonly nativePickFile: boolean;
  readonly nativeScanQr: boolean;
  readonly shareTimeline: boolean;
  readonly stayInShellOnRevoke: boolean;
}

export interface HostAdapter {
  readonly env: RuntimeEnv;
  readonly capabilities: HostCapabilities;
  init(): void;
  syncAppearance(payload: HostAppearancePayload): void;
  saveFile(blob: Blob, filename: string, options: SaveFileOptions): Promise<SaveFileResult>;
  pickImage(maxBytes?: number): Promise<PickImageResult>;
  pickFile(options?: PickFileOptions): Promise<PickFileResult>;
  scanQr(): Promise<ScanQrResult>;
  openShareTimeline(): Promise<boolean>;
  openAppSettings(): boolean;
  checkAppUpdate(): boolean;
  joinQQGroup(groupKey: string, groupNumber?: string): boolean;
  getAppInfo(): XykcbAppInfo | null;
  navigateAfterConsentRevoked(): void;
  resetForTest?(): void;
}
