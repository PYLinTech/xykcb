import type { LoginResponse, TermConfig } from '@/api/types';
import { createDefaultLocalTerm, sanitizeLocalTermConfig } from '@/domain/localTermPresets';
import {
  pruneOrphanedAccountChunks,
  removeAccountChunk,
  V4_MIGRATED_SESSION_TOKEN,
  writeAccountSection,
} from '@/platform/localDataStore';
import {
  useAuthStore,
  type AccountId,
  type LoginCredentialsInput,
  type StoredAccount,
} from '@/stores/auth';
import { useCoupleSpaceStore } from '@/stores/coupleSpace';
import { useCustomCoursesStore } from '@/stores/customCourses';
import { useScheduleStore } from '@/stores/schedule';
import { useSettingsStore } from '@/stores/settings';

export function purgeOrphanedAccountData(): void {
  const authStore = useAuthStore();
  const customStore = useCustomCoursesStore();
  const validIds = new Set(authStore.accounts.map((a) => a.id));

  pruneOrphanedAccountChunks(validIds);
  customStore.pruneAccounts(validIds);
  useCoupleSpaceStore().pruneWithAccounts(validIds);
}

export function activateCurrentAccount(opts?: {
  syncSettings?: boolean;
  skipRemoteSync?: boolean;
}): void {
  const authStore = useAuthStore();
  const scheduleStore = useScheduleStore();
  const settingsStore = useSettingsStore();

  purgeOrphanedAccountData();

  if (opts?.syncSettings !== false) {
    settingsStore.loadForAccount(authStore.activeAccountId);
  }
  const hasCache = scheduleStore.loadForAccount({ skipPartnerRemote: true });

  if (authStore.isLoggedIn && !opts?.skipRemoteSync) {
    if (authStore.isLocalActive) {
      scheduleStore.syncPartnerForActiveAccount();
      return;
    }

    const runRemoteSync = () => {
      void authStore.fetchSchools();
      if (!authStore.user) {
        void authStore.fetchMe().catch(() => undefined);
      }
      if (!hasCache || settingsStore.autoUpdate || scheduleStore.isCacheStale()) {
        void scheduleStore.refresh({ scope: 'all' }).catch(() => undefined);
      } else {
        scheduleStore.syncPartnerForActiveAccount();
      }
    };

    const initialAccountId = authStore.activeAccountId;
    const activeToken =
      authStore.accounts.find((item) => item.id === initialAccountId)?.sessionToken || '';
    if (activeToken === V4_MIGRATED_SESSION_TOKEN) {
      void import('@/platform/migrateV4Data')
        .then(({ waitForPendingV4Migration }) => waitForPendingV4Migration())
        .then(() => {
          if (authStore.activeAccountId === initialAccountId && authStore.isLoggedIn) {
            runRemoteSync();
          }
        })
        .catch(() => undefined);
      return;
    }

    runRemoteSync();
  }
}

export function switchActiveAccount(targetAccountId: AccountId): boolean {
  const authStore = useAuthStore();
  if (targetAccountId === authStore.activeAccountId) {
    return true;
  }
  const ok = authStore.switchAccount(targetAccountId);
  if (!ok) {
    return false;
  }
  activateCurrentAccount({ syncSettings: true });
  return true;
}

export async function completeLoginSession(
  req: LoginCredentialsInput
): Promise<LoginResponse> {
  const authStore = useAuthStore();
  const scheduleStore = useScheduleStore();
  const settingsStore = useSettingsStore();

  const res = await authStore.performLogin(req);
  settingsStore.loadForAccount(authStore.activeAccountId);
  scheduleStore.loadForAccount({ skipPartnerRemote: true });
  if (authStore.hasCapability('schedule')) {
    void scheduleStore.refresh({ scope: 'all' }).catch(() => undefined);
  }
  return res;
}

export function createLocalAccountSession(input: {
  name: string;
  note?: string;
  term: TermConfig;
}): StoredAccount {
  const authStore = useAuthStore();
  const scheduleStore = useScheduleStore();
  const settingsStore = useSettingsStore();

  const sanitizedTerm =
    sanitizeLocalTermConfig(input.term) || createDefaultLocalTerm([], 'standard10');
  const created = authStore.createLocalAccount({
    name: input.name,
    note: input.note,
  });
  writeAccountSection(created.id, 'localTerms', {
    currentTermId: sanitizedTerm.termId,
    terms: [sanitizedTerm],
  });
  settingsStore.loadForAccount(created.id);
  scheduleStore.loadForAccount({ skipPartnerRemote: true });
  return created;
}

export function signOutAccount(targetAccountId: AccountId): {
  removedActive: boolean;
  switchedTo: StoredAccount | null;
  signedOutAll: boolean;
} {
  const authStore = useAuthStore();
  const scheduleStore = useScheduleStore();
  const settingsStore = useSettingsStore();
  const customStore = useCustomCoursesStore();

  const res = authStore.removeAccount(targetAccountId);
  useCoupleSpaceStore().pruneWithAccounts(new Set(authStore.accounts.map((a) => a.id)));
  customStore.clearAccount(targetAccountId);
  removeAccountChunk(targetAccountId);

  if (res.removedActive) {
    if (res.nextActiveAccount) {
      activateCurrentAccount({ syncSettings: true });
    } else {
      scheduleStore.reset();
      settingsStore.loadForAccount('');
    }
  }

  return {
    removedActive: res.removedActive,
    switchedTo: res.nextActiveAccount,
    signedOutAll: !authStore.isLoggedIn,
  };
}
