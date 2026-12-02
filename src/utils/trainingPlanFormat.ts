import type { TrainingPlanItem } from '@/api/types';
import { formatNumberRanges } from '@/domain/scheduleEngine';

const BARE_BOOLEAN_TOKENS = new Set(['是', '否', 'true', 'false', 'yes', 'no', '1', '0']);

/** Hides redundant or bare boolean flags (such as upstream "是"/"否" on whetherTest). */
export function displayStatusChip(
  item: Pick<TrainingPlanItem, 'whetherToTest' | 'courseNature' | 'courseAttr'>
): string {
  const val = (item.whetherToTest || '').trim();
  if (!val) return '';
  if (val === (item.courseNature || '').trim() || val === (item.courseAttr || '').trim()) {
    return '';
  }
  if (BARE_BOOLEAN_TOKENS.has(val.toLowerCase())) {
    return '';
  }
  return val;
}

/** Parses comma/delimiter-separated positive integer semesters (e.g. "2,1,3,4" -> [1,2,3,4]). */
export function parseSemesterNums(raw?: string): number[] | null {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.includes('-')) return null;
  const parts = trimmed
    .split(/[,\uFF0C\u3001\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const seen = new Set<number>();
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n <= 0) return null;
    seen.add(n);
  }
  return Array.from(seen).sort((a, b) => a - b);
}

/** Normalizes unordered numeric semester lists so "2,1,3,4" and "1,2,3,4" share one group key. */
export function normalizeSemesterKey(raw?: string): string {
  const nums = parseSemesterNums(raw);
  return nums ? nums.join(',') : (raw || '').trim();
}

/** Formats numeric semesters into ordinal labels (e.g. "第 1-4 学期") while preserving term IDs. */
export function formatSemesterLabel(
  raw: string | undefined,
  formatOrdinal: (range: string) => string
): string {
  const nums = parseSemesterNums(raw);
  if (!nums) return (raw || '').trim();
  return formatOrdinal(formatNumberRanges(nums));
}

/** Sorts empty groups last and compares normalized numeric semester tuples in natural ascending order. */
export function compareSemesterKeys(a: string, b: string): number {
  const ta = a.trim();
  const tb = b.trim();
  if (ta === tb) return 0;
  if (!ta) return 1;
  if (!tb) return -1;

  const aNums = parseSemesterNums(ta);
  const bNums = parseSemesterNums(tb);
  if (aNums && bNums) {
    const minLen = Math.min(aNums.length, bNums.length);
    for (let i = 0; i < minLen; i++) {
      if (aNums[i] !== bNums[i]) {
        return aNums[i] - bNums[i];
      }
    }
    return aNums.length - bNums.length;
  }
  if (aNums) return -1;
  if (bNums) return 1;
  return ta.localeCompare(tb, undefined, { numeric: true });
}
