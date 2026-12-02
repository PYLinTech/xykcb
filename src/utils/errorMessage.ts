import { ApiError, type CaptchaChallenge } from '@/api/types';
import { i18n } from '@/i18n';

export function formatApiError(err: unknown): string {
  const { t, te } = i18n.global;
  if (err instanceof ApiError) {
    const key = `errors.${err.code}`;
    if (te(key)) {
      return t(key);
    }
    return err.message || err.code;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return t('errors.INTERNAL_ERROR');
}

export function extractCaptchaFromError(err: unknown): CaptchaChallenge | null {
  if (!(err instanceof ApiError) || !err.data || typeof err.data !== 'object') {
    return null;
  }
  const candidate = err.data as Partial<CaptchaChallenge>;
  if (
    typeof candidate.challengeToken === 'string' &&
    typeof candidate.imageDataUrl === 'string'
  ) {
    return {
      challengeToken: candidate.challengeToken,
      imageDataUrl: candidate.imageDataUrl,
      expiresAt: Number(candidate.expiresAt || 0),
    };
  }
  return null;
}
