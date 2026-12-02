/** Return `window.localStorage` safely without throwing SecurityError in restricted contexts. */
export function getSafeLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    const ls = window.localStorage;
    if (
      ls &&
      typeof ls.getItem === 'function' &&
      typeof ls.setItem === 'function' &&
      typeof ls.removeItem === 'function'
    ) {
      return ls;
    }
  } catch {
    // Blocked in sandboxed iframes, private mode, or disabled-cookie contexts
  }
  return null;
}

export function safeStorageGet(key: string): string | null {
  const ls = getSafeLocalStorage();
  if (!ls) return null;
  try {
    return ls.getItem(key);
  } catch {
    return null;
  }
}

export function safeStorageSet(key: string, value: string): boolean {
  const ls = getSafeLocalStorage();
  if (!ls) return false;
  try {
    ls.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function safeStorageRemove(key: string): void {
  const ls = getSafeLocalStorage();
  if (!ls) return;
  try {
    ls.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

export function safeStorageKeys(): string[] {
  const ls = getSafeLocalStorage();
  if (!ls || typeof ls.key !== 'function') return [];
  const keys: string[] = [];
  try {
    const len = ls.length;
    for (let i = 0; i < len; i++) {
      const k = ls.key(i);
      if (k) keys.push(k);
    }
  } catch {
    // Ignore storage errors
  }
  return keys;
}
