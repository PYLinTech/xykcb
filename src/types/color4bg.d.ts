declare module 'color4bg' {
  export interface ColorBgParams {
    dom?: string;
    colors?: string[];
    seed?: number;
    loop?: boolean;
    resize_mode?: string;
    options?: Record<string, unknown>;
  }

  export class ColorBg {
    loop: boolean;
    seed: number;
    gl?: WebGLRenderingContext;
    constructor(params?: ColorBgParams, num?: number);
    colors(colorsList: string[]): void;
    start(): void;
    resize(): void;
    reset(seed?: number): void;
    destroy(): void;
  }

  export class BlurGradientBg extends ColorBg {
    rttProgram?: {
      uniforms?: {
        u_time?: { value: number };
      };
    };
    _animate?: () => void;
    constructor(params?: ColorBgParams);
    update(option: 'noise' | string, val: number | string): void;
  }
}
