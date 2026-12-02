import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import {
  readCommonSection,
  removeCommonSection,
  writeCommonSection,
} from '@/platform/localDataStore';
import { useAuthStore, type AccountId, type StoredAccount } from './auth';

type CoupleRole = 'primary' | 'secondary';

interface CoupleBinding {
  primaryAccountId: AccountId;
  secondaryAccountId: AccountId;
  createdAt: number;
}

function readBinding(): CoupleBinding | null {
  try {
    const parsed = readCommonSection<Partial<CoupleBinding> | null>('couple', null);
    if (!parsed || typeof parsed !== 'object') return null;
    const primary = typeof parsed.primaryAccountId === 'string' ? parsed.primaryAccountId.trim() : '';
    const secondary =
      typeof parsed.secondaryAccountId === 'string' ? parsed.secondaryAccountId.trim() : '';
    if (!primary || !secondary || primary === secondary) return null;
    const createdAt = Number(parsed.createdAt ?? 0);
    return {
      primaryAccountId: primary,
      secondaryAccountId: secondary,
      createdAt: Number.isFinite(createdAt) && createdAt > 0 ? createdAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function writeBinding(next: CoupleBinding | null): void {
  if (!next) {
    removeCommonSection('couple');
    return;
  }
  writeCommonSection('couple', next);
}

/**
 * Manages the primary–secondary Couple Space binding between two signed-in accounts.
 */
export const useCoupleSpaceStore = defineStore('coupleSpace', () => {
  const authStore = useAuthStore();
  const binding = ref<CoupleBinding | null>(readBinding());

  const primaryAccount = computed<StoredAccount | null>(() => {
    const cur = binding.value;
    if (!cur) return null;
    return authStore.accounts.find((a) => a.id === cur.primaryAccountId) ?? null;
  });

  const secondaryAccount = computed<StoredAccount | null>(() => {
    const cur = binding.value;
    if (!cur) return null;
    return authStore.accounts.find((a) => a.id === cur.secondaryAccountId) ?? null;
  });

  const isBound = computed<boolean>(() =>
    Boolean(
      primaryAccount.value &&
        secondaryAccount.value &&
        primaryAccount.value.id !== secondaryAccount.value.id
    )
  );

  const isActivePrimary = computed<boolean>(() =>
    Boolean(isBound.value && authStore.activeAccountId === primaryAccount.value?.id)
  );

  const activePartnerAccount = computed<StoredAccount | null>(() =>
    isActivePrimary.value ? secondaryAccount.value : null
  );

  function getAccountRole(accountId: AccountId): CoupleRole | null {
    if (!isBound.value || !accountId) return null;
    if (primaryAccount.value?.id === accountId) return 'primary';
    if (secondaryAccount.value?.id === accountId) return 'secondary';
    return null;
  }

  function bind(primaryAccountId: AccountId, secondaryAccountId: AccountId): boolean {
    const pId = primaryAccountId.trim();
    const sId = secondaryAccountId.trim();
    if (!pId || !sId || pId === sId) return false;
    const hasPrimary = authStore.accounts.some((a) => a.id === pId);
    const hasSecondary = authStore.accounts.some((a) => a.id === sId);
    if (!hasPrimary || !hasSecondary) return false;

    const next: CoupleBinding = {
      primaryAccountId: pId,
      secondaryAccountId: sId,
      createdAt: Date.now(),
    };
    binding.value = next;
    writeBinding(next);
    return true;
  }

  function unbind(): void {
    binding.value = null;
    writeBinding(null);
  }

  function pruneWithAccounts(validIds: ReadonlySet<AccountId>): void {
    const cur = binding.value;
    if (!cur) return;
    if (
      cur.primaryAccountId === cur.secondaryAccountId ||
      !validIds.has(cur.primaryAccountId) ||
      !validIds.has(cur.secondaryAccountId)
    ) {
      unbind();
    }
  }

  function canModifyAccountCourses(targetAccountId: AccountId): boolean {
    const target = targetAccountId.trim();
    const active = authStore.activeAccountId.trim();
    if (!target || !active) return false;
    if (target === active) return true;
    return Boolean(isActivePrimary.value && activePartnerAccount.value?.id === target);
  }

  return {
    binding,
    primaryAccount,
    secondaryAccount,
    isBound,
    isActivePrimary,
    activePartnerAccount,
    getAccountRole,
    canModifyAccountCourses,
    bind,
    unbind,
    pruneWithAccounts,
  };
});
