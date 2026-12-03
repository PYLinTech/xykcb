import type { RuntimeEnv } from './types';

/**
 * Resolves the current runtime host environment strictly from User-Agent.
 */
export function getRuntimeEnv(): RuntimeEnv {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/XYKCBApp\//i.test(ua)) return 'app';
  if (/miniProgram/i.test(ua)) return 'miniprogram';
  return 'web';
}

export function isAppEnv(): boolean {
  return getRuntimeEnv() === 'app';
}

export function isMiniProgramEnv(): boolean {
  return getRuntimeEnv() === 'miniprogram';
}

export function isEmbeddedHost(): boolean {
  return getRuntimeEnv() !== 'web';
}

export function getRuntimeEnvI18nKey():
  | 'mine.about.runtimeApp'
  | 'mine.about.runtimeMiniProgram'
  | 'mine.about.runtimeWeb' {
  const env = getRuntimeEnv();
  if (env === 'app') return 'mine.about.runtimeApp';
  if (env === 'miniprogram') return 'mine.about.runtimeMiniProgram';
  return 'mine.about.runtimeWeb';
}
