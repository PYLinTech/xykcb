import { defineStore } from 'pinia';
import { ref } from 'vue';
import {
  normalizeSortedNumbers,
  type CustomCourseItem,
} from '@/domain/scheduleEngine';
import {
  listStoredAccountIds,
  measureJsonBytes,
  readAccountSection,
  removeAccountSection,
  writeAccountSection,
} from '@/platform/localDataStore';

type CustomCourseStoreMap = Record<string, Record<string, CustomCourseItem[]>>;

function sanitizeCustomItem(raw: unknown, fallbackTermId: string): CustomCourseItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = raw as Partial<CustomCourseItem>;
  const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  if (!id) return null;
  const rawWd = Number(candidate.weekday);
  const rawUpdated = Number(candidate.updatedAt ?? 0);
  return {
    id,
    type: candidate.type === 'override' ? 'override' : 'add',
    targetHash: candidate.type === 'override' ? String(candidate.targetHash || '') : '',
    termId:
      typeof candidate.termId === 'string' && candidate.termId.trim()
        ? candidate.termId
        : fallbackTermId,
    name: typeof candidate.name === 'string' ? candidate.name : '',
    location: typeof candidate.location === 'string' ? candidate.location : '',
    teacher: typeof candidate.teacher === 'string' ? candidate.teacher : '',
    weeks: normalizeSortedNumbers(candidate.weeks),
    weekday: Number.isFinite(rawWd) && rawWd >= 0 && rawWd <= 7 ? Math.floor(rawWd) : 0,
    sections: normalizeSortedNumbers(candidate.sections),
    updatedAt: Number.isFinite(rawUpdated) ? rawUpdated : 0,
  };
}

function loadAccountTermsMap(accountId: string): Record<string, CustomCourseItem[]> {
  if (!accountId) return {};
  const rawList = readAccountSection<unknown[]>(accountId, 'customCourses', []);
  if (!Array.isArray(rawList) || rawList.length === 0) return {};
  const cleanTerms: Record<string, CustomCourseItem[]> = {};
  for (const item of rawList) {
    const clean = sanitizeCustomItem(item, '');
    if (!clean || !clean.termId) continue;
    if (!cleanTerms[clean.termId]) {
      cleanTerms[clean.termId] = [];
    }
    cleanTerms[clean.termId]!.push(clean);
  }
  return cleanTerms;
}

function loadRawMap(): CustomCourseStoreMap {
  const cleanMap: CustomCourseStoreMap = {};
  for (const accountId of listStoredAccountIds()) {
    const termsMap = loadAccountTermsMap(accountId);
    if (Object.keys(termsMap).length > 0) {
      cleanMap[accountId] = termsMap;
    }
  }
  return cleanMap;
}

function flattenTermsMap(termMap?: Record<string, CustomCourseItem[]>): CustomCourseItem[] {
  if (!termMap) return [];
  const items: CustomCourseItem[] = [];
  for (const list of Object.values(termMap)) {
    if (Array.isArray(list)) {
      items.push(...list);
    }
  }
  return items;
}

function saveAccountCourses(
  accountId: string,
  termMap?: Record<string, CustomCourseItem[]>
): void {
  if (!accountId) return;
  const flattened = flattenTermsMap(termMap);
  if (flattened.length === 0) {
    removeAccountSection(accountId, 'customCourses');
    return;
  }
  writeAccountSection(accountId, 'customCourses', flattened);
}

export function createCustomCourseId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export const useCustomCoursesStore = defineStore('customCourses', () => {
  const storeMap = ref<CustomCourseStoreMap>(loadRawMap());

  function getForTerm(accountId: string, termId: string): CustomCourseItem[] {
    if (!accountId || !termId) return [];
    const list = storeMap.value[accountId]?.[termId];
    return Array.isArray(list) ? list : [];
  }

  function findById(accountId: string, id: string): CustomCourseItem | null {
    if (!accountId || !id) return null;
    const termMap = storeMap.value[accountId];
    if (!termMap) return null;
    for (const list of Object.values(termMap)) {
      const hit = list?.find((item) => item.id === id);
      if (hit) return hit;
    }
    return null;
  }

  function upsert(
    accountId: string,
    draft: Omit<CustomCourseItem, 'id' | 'updatedAt'> & { id?: string }
  ): CustomCourseItem | null {
    const rawWd = Number(draft.weekday);
    const normalized: CustomCourseItem = {
      id: draft.id || createCustomCourseId(),
      type: draft.type === 'override' ? 'override' : 'add',
      targetHash: draft.type === 'override' ? String(draft.targetHash || '') : '',
      termId: String(draft.termId || ''),
      name: String(draft.name || '').trim(),
      location: String(draft.location || '').trim(),
      teacher: String(draft.teacher || '').trim(),
      weeks: normalizeSortedNumbers(draft.weeks),
      weekday: Number.isFinite(rawWd) && rawWd >= 1 && rawWd <= 7 ? Math.floor(rawWd) : 0,
      sections: normalizeSortedNumbers(draft.sections),
      updatedAt: Date.now(),
    };

    if (!accountId || !normalized.termId) return null;

    const next: CustomCourseStoreMap = { ...storeMap.value };
    if (!next[accountId]) next[accountId] = {};
    const currentList = [...(next[accountId][normalized.termId] || [])];
    const idx = currentList.findIndex(
      (i) =>
        i.id === normalized.id ||
        (normalized.type === 'override' &&
          Boolean(normalized.targetHash) &&
          i.type === 'override' &&
          i.targetHash === normalized.targetHash)
    );
    if (idx >= 0) {
      currentList[idx] = normalized;
    } else {
      currentList.push(normalized);
    }
    next[accountId] = {
      ...next[accountId],
      [normalized.termId]: currentList,
    };
    storeMap.value = next;
    saveAccountCourses(accountId, next[accountId]);
    return normalized;
  }

  function bulkAdd(
    accountId: string,
    drafts: Array<Omit<CustomCourseItem, 'id' | 'type' | 'targetHash' | 'updatedAt'>>
  ): number {
    if (!accountId || !Array.isArray(drafts) || drafts.length === 0) return 0;

    const now = Date.now();
    const next: CustomCourseStoreMap = { ...storeMap.value };
    const accountTerms: Record<string, CustomCourseItem[]> = { ...(next[accountId] || {}) };
    const clonedTermIds = new Set<string>();
    let addedCount = 0;

    for (const draft of drafts) {
      const termId = String(draft.termId || '').trim();
      const name = String(draft.name || '').trim();
      const rawWd = Number(draft.weekday);
      const weekday = Number.isFinite(rawWd) && rawWd >= 1 && rawWd <= 7 ? Math.floor(rawWd) : 0;
      const weeks = normalizeSortedNumbers(draft.weeks);
      const sections = normalizeSortedNumbers(draft.sections);
      if (!termId || !name || !weekday || weeks.length === 0 || sections.length === 0) {
        continue;
      }

      if (!clonedTermIds.has(termId)) {
        accountTerms[termId] = accountTerms[termId] ? [...accountTerms[termId]!] : [];
        clonedTermIds.add(termId);
      }
      accountTerms[termId]!.push({
        id: createCustomCourseId(),
        type: 'add',
        targetHash: '',
        termId,
        name,
        location: String(draft.location || '').trim(),
        teacher: String(draft.teacher || '').trim(),
        weeks,
        weekday,
        sections,
        updatedAt: now,
      });
      addedCount += 1;
    }

    if (addedCount > 0) {
      next[accountId] = accountTerms;
      storeMap.value = next;
      saveAccountCourses(accountId, accountTerms);
    }
    return addedCount;
  }

  function remove(accountId: string, id: string): void {
    if (!accountId || !id || !storeMap.value[accountId]) return;
    const next: CustomCourseStoreMap = { ...storeMap.value };
    const termMap = { ...next[accountId] };
    let changed = false;
    for (const termId of Object.keys(termMap)) {
      const filtered = (termMap[termId] || []).filter((item) => item.id !== id);
      if (filtered.length !== (termMap[termId] || []).length) {
        if (filtered.length === 0) {
          delete termMap[termId];
        } else {
          termMap[termId] = filtered;
        }
        changed = true;
      }
    }
    if (changed) {
      if (Object.keys(termMap).length === 0) {
        delete next[accountId];
      } else {
        next[accountId] = termMap;
      }
      storeMap.value = next;
      saveAccountCourses(accountId, next[accountId]);
    }
  }

  function clearTerm(accountId: string, termId: string): void {
    const trimmedTermId = termId.trim();
    if (!accountId || !trimmedTermId || !storeMap.value[accountId]?.[trimmedTermId]) return;
    const next: CustomCourseStoreMap = { ...storeMap.value };
    const termMap = { ...next[accountId] };
    delete termMap[trimmedTermId];
    if (Object.keys(termMap).length === 0) {
      delete next[accountId];
    } else {
      next[accountId] = termMap;
    }
    storeMap.value = next;
    saveAccountCourses(accountId, next[accountId]);
  }

  function clearAccount(accountId: string): void {
    if (!accountId) return;
    if (storeMap.value[accountId]) {
      const next: CustomCourseStoreMap = { ...storeMap.value };
      delete next[accountId];
      storeMap.value = next;
    }
    removeAccountSection(accountId, 'customCourses');
  }

  function pruneAccounts(validAccountIds: ReadonlySet<string>): void {
    const next: CustomCourseStoreMap = { ...storeMap.value };
    let mutated = false;
    for (const id of Object.keys(next)) {
      if (!validAccountIds.has(id)) {
        delete next[id];
        mutated = true;
      }
    }
    if (mutated) {
      storeMap.value = next;
    }
    for (const id of listStoredAccountIds()) {
      if (!validAccountIds.has(id)) {
        removeAccountSection(id, 'customCourses');
      }
    }
  }

  function getAccountBytes(accountId: string): number {
    if (!accountId) return 0;
    const flattened = flattenTermsMap(storeMap.value[accountId]);
    return flattened.length > 0 ? measureJsonBytes(flattened) : 0;
  }

  function getOtherAccountsBytes(activeAccountId: string): number {
    let total = 0;
    for (const id of Object.keys(storeMap.value)) {
      if (id !== activeAccountId) {
        total += getAccountBytes(id);
      }
    }
    return total;
  }

  return {
    getForTerm,
    findById,
    upsert,
    bulkAdd,
    remove,
    clearTerm,
    clearAccount,
    pruneAccounts,
    getAccountBytes,
    getOtherAccountsBytes,
  };
});
