import {
  readCommonSection,
  removeCommonSection,
  writeCommonSection,
} from '@/platform/localDataStore';

export const CURRENT_LEGAL_POLICY_VERSION = '2026-12-03';

export interface OnboardingStoredState {
  completed: boolean;
  policyVersion: string;
  acceptedAt: number;
}

/** Check whether the current device has completed Onboarding for the active policy version. */
export function hasCompletedOnboarding(): boolean {
  const stored = readCommonSection<OnboardingStoredState | null>('onboarding', null);
  return (
    stored !== null &&
    stored.completed === true &&
    stored.policyVersion === CURRENT_LEGAL_POLICY_VERSION
  );
}

/** Persist Onboarding and agreement consent completion for the active policy version. */
export function markOnboardingCompleted(): void {
  writeCommonSection('onboarding', {
    completed: true,
    policyVersion: CURRENT_LEGAL_POLICY_VERSION,
    acceptedAt: Date.now(),
  } satisfies OnboardingStoredState);
}

/** Clear stored Onboarding completion state. */
export function resetOnboardingState(): void {
  removeCommonSection('onboarding');
}
