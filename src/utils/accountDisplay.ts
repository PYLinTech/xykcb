import { i18n } from '@/i18n';
import type { StoredAccount } from '@/stores/auth';

export function getAccountDisplayName(
  acc: Pick<StoredAccount, 'account' | 'user'> | null | undefined
): string {
  if (!acc) return '-';
  return acc.user?.name || acc.user?.studentId || acc.account || '-';
}

export function getAccountAvatarInitial(
  acc: Pick<StoredAccount, 'account' | 'user'> | null | undefined,
  fallback?: string
): string {
  const name = acc?.user?.name || acc?.user?.studentId || acc?.account || '';
  const ch = name ? Array.from(name)[0] : '';
  return ch || fallback || Array.from(i18n.global.t('app.title'))[0] || 'X';
}
