/// <reference types="vite/client" />

import type { XykcbAppBridge } from '@/utils/appBridge';

declare global {
  interface Window {
    XYKCBApp?: XykcbAppBridge;
    __xykcbHandleBack?: () => boolean;
  }
}

export {};
