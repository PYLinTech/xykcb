/// <reference types="vite/client" />

import type { XykcbAppBridge } from '@/platform/host/types';

declare global {
  interface Window {
    XYKCBApp?: XykcbAppBridge;
    __xykcbHandleBack?: () => boolean;
    __xykcbShowExitHint?: (durationMs?: number) => boolean;
  }
}

export {};
