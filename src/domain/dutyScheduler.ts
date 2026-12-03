import { isBusyAt, type DutyBusyRun } from '@/domain/dutyCodec';
import { getFirstWeekMonday, parseDateOnly } from '@/domain/scheduleEngine';

export type DutyGranularity = 'large' | 'small';
export type DutyCellKey = string;

export interface DutySlot {
  key: string;
  label: string;
  subLabel?: string;
  sections: number[];
}

export interface DutyMember {
  id: string;
  fingerprint: string;
  name: string;
  version: number;
  termId: string;
  startDate: string;
  totalWeeks: number;
  maxSections: number;
  /** 0 = all weeks; 1..totalWeeks = single specific week */
  scopeWeek: number;
  runs: DutyBusyRun[];
  source: 'qr' | 'self' | 'manual';
  importedAt: number;
}

export interface DutyScheduleConfig {
  granularity: DutyGranularity;
  rangeStart: number;
  rangeEnd: number;
  includeWeekend: boolean;
  peoplePerSlot: number;
  maxShiftsPerPerson: number;
}

interface DutyAutoScheduleResult {
  assignments: Record<DutyCellKey, string[]>;
  shortages: Record<DutyCellKey, number>;
  shiftCounts: Record<string, number>;
}

export function buildDutyCellKey(weekday: number, slotKey: string): DutyCellKey {
  return `${weekday}:${slotKey}`;
}

function formatTimeRange(
  sections: number[],
  timeMap: Map<number, { start: string; end: string }>
): string | undefined {
  if (sections.length === 0) return undefined;
  const first = timeMap.get(sections[0]);
  const last = timeMap.get(sections[sections.length - 1]);
  if (!first?.start || !last?.end) return undefined;
  return `${first.start}-${last.end}`;
}

/**
 * Builds time-slot rows for either large-section blocks or individual small sections.
 */
export function buildDutySlots(
  granularity: DutyGranularity,
  maxSections: number,
  largeGroups?: ReadonlyArray<{ sections: ReadonlyArray<number> }>,
  timeSlots?: ReadonlyArray<{ section: number; start: string; end: string }>
): DutySlot[] {
  const safeMax = Math.max(1, Math.min(24, Math.round(maxSections || 10)));
  const timeMap = new Map<number, { start: string; end: string }>();
  for (const item of timeSlots || []) {
    timeMap.set(item.section, { start: item.start, end: item.end });
  }

  if (granularity === 'small') {
    const out: DutySlot[] = [];
    for (let s = 1; s <= safeMax; s++) {
      const sections = [s];
      out.push({
        key: `s-${s}`,
        label: String(s),
        subLabel: formatTimeRange(sections, timeMap),
        sections,
      });
    }
    return out;
  }

  const normalizedGroups: number[][] = [];
  const covered = new Set<number>();

  if (largeGroups && largeGroups.length > 0) {
    const sorted = [...largeGroups]
      .map((g) => [...g.sections].filter((s) => s >= 1 && s <= safeMax).sort((a, b) => a - b))
      .filter((arr) => arr.length > 0)
      .sort((a, b) => a[0] - b[0]);

    for (const secs of sorted) {
      normalizedGroups.push(secs);
      for (const s of secs) covered.add(s);
    }
  }

  // Pair any uncovered sections (e.g. when no largeGroups passed or maxSections exceeds primary)
  let s = 1;
  while (s <= safeMax) {
    if (covered.has(s)) {
      s += 1;
      continue;
    }
    if (s + 1 <= safeMax && !covered.has(s + 1)) {
      normalizedGroups.push([s, s + 1]);
      covered.add(s);
      covered.add(s + 1);
      s += 2;
    } else {
      normalizedGroups.push([s]);
      covered.add(s);
      s += 1;
    }
  }

  normalizedGroups.sort((a, b) => a[0] - b[0]);

  return normalizedGroups.map((sections) => {
    const first = sections[0];
    const last = sections[sections.length - 1];
    const label = first === last ? String(first) : `${first}-${last}`;
    return {
      key: `l-${sections.join('-')}`,
      label,
      subLabel: formatTimeRange(sections, timeMap),
      sections,
    };
  });
}

/**
 * Resolves the concrete list of week numbers targeted by the scheduling config.
 */
export function resolveTargetWeeks(
  config: Pick<DutyScheduleConfig, 'rangeStart' | 'rangeEnd'>,
  maxTotalWeeks: number
): number[] {
  const safeMax = Math.max(1, Math.min(32, Math.round(maxTotalWeeks || 20)));
  const a = Math.max(1, Math.min(safeMax, Math.round(config.rangeStart || 1)));
  const b = Math.max(1, Math.min(safeMax, Math.round(config.rangeEnd || a)));
  const start = Math.min(a, b);
  const end = Math.max(a, b);
  const weeks: number[] = [];
  for (let w = start; w <= end; w++) {
    weeks.push(w);
  }
  return weeks;
}

/**
 * Checks whether the member's shared week scope covers all requested targetWeeks.
 */
export function isMemberCoveredForWeeks(
  member: Pick<DutyMember, 'scopeWeek'>,
  targetWeeks: ReadonlyArray<number>
): boolean {
  if (member.scopeWeek === 0) return true;
  return targetWeeks.length === 1 && targetWeeks[0] === member.scopeWeek;
}

/**
 * Returns true only if the member covers targetWeeks and has zero classes across all targetWeeks and sections.
 */
function isMemberFreeForCell(
  member: Pick<DutyMember, 'runs' | 'scopeWeek'>,
  targetWeeks: ReadonlyArray<number>,
  weekday: number,
  sections: ReadonlyArray<number>
): boolean {
  if (!isMemberCoveredForWeeks(member, targetWeeks)) {
    return false;
  }
  for (const w of targetWeeks) {
    for (const sec of sections) {
      if (isBusyAt(member.runs, w, weekday, sec)) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Splits members into free, busy, and outOfScope lists for a given timetable cell.
 */
export function getCellAvailability(
  members: ReadonlyArray<DutyMember>,
  targetWeeks: ReadonlyArray<number>,
  weekday: number,
  sections: ReadonlyArray<number>
): { free: DutyMember[]; busy: DutyMember[]; outOfScope: DutyMember[] } {
  const free: DutyMember[] = [];
  const busy: DutyMember[] = [];
  const outOfScope: DutyMember[] = [];
  for (const m of members) {
    if (m.source === 'manual') continue;
    if (!isMemberCoveredForWeeks(m, targetWeeks)) {
      outOfScope.push(m);
    } else if (isMemberFreeForCell(m, targetWeeks, weekday, sections)) {
      free.push(m);
    } else {
      busy.push(m);
    }
  }
  return { free, busy, outOfScope };
}

function hashTieBreak(memberId: string, cellKey: string, seed: number): number {
  let h = (seed ^ 0x811c9dc5) >>> 0;
  const input = `${memberId}|${cellKey}`;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Counts valid assigned shifts per member across active cells.
 */
export function computeMemberShiftCounts(
  members: ReadonlyArray<Pick<DutyMember, 'id'>>,
  assignments: Record<DutyCellKey, ReadonlyArray<string>>,
  disabledCells?: ReadonlySet<DutyCellKey>
): Record<string, number> {
  const counts: Record<string, number> = {};
  const memberIds = new Set(members.map((m) => m.id));
  for (const m of members) {
    counts[m.id] = 0;
  }
  for (const [cellKey, assigned] of Object.entries(assignments)) {
    if (disabledCells?.has(cellKey)) continue;
    for (const id of assigned) {
      if (memberIds.has(id)) {
        counts[id] = (counts[id] || 0) + 1;
      }
    }
  }
  return counts;
}

/**
 * Counts how many enabled cells each member is completely free in.
 */
export function computeMemberFreeSlotCounts(
  members: ReadonlyArray<DutyMember>,
  slots: ReadonlyArray<DutySlot>,
  weekdays: ReadonlyArray<number>,
  targetWeeks: ReadonlyArray<number>,
  disabledCells?: ReadonlySet<DutyCellKey>
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const m of members) {
    counts[m.id] = 0;
  }
  for (const weekday of weekdays) {
    for (const slot of slots) {
      const cellKey = buildDutyCellKey(weekday, slot.key);
      if (disabledCells?.has(cellKey)) continue;
      for (const m of members) {
        if (m.source === 'manual') continue;
        if (isMemberFreeForCell(m, targetWeeks, weekday, slot.sections)) {
          counts[m.id] += 1;
        }
      }
    }
  }
  return counts;
}

/**
 * Assigns members evenly across enabled unlocked slots using MRV ordering and workload balancing.
 */
export function generateDutyAssignments(params: {
  members: ReadonlyArray<DutyMember>;
  slots: ReadonlyArray<DutySlot>;
  weekdays: ReadonlyArray<number>;
  targetWeeks: ReadonlyArray<number>;
  peoplePerSlot: number;
  maxShiftsPerPerson: number;
  existingAssignments?: Record<DutyCellKey, ReadonlyArray<string>>;
  pinnedAssignments?: Record<DutyCellKey, ReadonlyArray<string>>;
  lockedCells?: ReadonlySet<DutyCellKey>;
  disabledCells?: ReadonlySet<DutyCellKey>;
  shuffleSeed?: number;
}): DutyAutoScheduleResult {
  const {
    members,
    slots,
    weekdays,
    targetWeeks,
    peoplePerSlot,
    maxShiftsPerPerson,
    existingAssignments = {},
    pinnedAssignments = {},
    lockedCells = new Set<DutyCellKey>(),
    disabledCells = new Set<DutyCellKey>(),
    shuffleSeed = 1,
  } = params;

  const targetCount = Math.max(1, Math.round(peoplePerSlot || 1));
  const memberIds = new Set(members.map((m) => m.id));
  const shiftCounts: Record<string, number> = {};
  const dayCounts: Record<string, Record<number, number>> = {};
  for (const m of members) {
    shiftCounts[m.id] = 0;
    dayCounts[m.id] = {};
  }

  const assignments: Record<DutyCellKey, string[]> = {};
  const shortages: Record<DutyCellKey, number> = {};

  interface PendingCell {
    cellKey: DutyCellKey;
    weekday: number;
    free: DutyMember[];
    pinned: string[];
    remaining: number;
  }
  const pending: PendingCell[] = [];

  for (const weekday of weekdays) {
    for (const slot of slots) {
      const cellKey = buildDutyCellKey(weekday, slot.key);
      if (disabledCells.has(cellKey)) {
        assignments[cellKey] = [];
        shortages[cellKey] = 0;
        continue;
      }

      if (lockedCells.has(cellKey)) {
        const preserved: string[] = [];
        const seen = new Set<string>();
        for (const id of existingAssignments[cellKey] || []) {
          if (memberIds.has(id) && !seen.has(id)) {
            seen.add(id);
            preserved.push(id);
            shiftCounts[id] = (shiftCounts[id] || 0) + 1;
            dayCounts[id][weekday] = (dayCounts[id][weekday] || 0) + 1;
          }
        }
        assignments[cellKey] = preserved;
        shortages[cellKey] = Math.max(0, targetCount - preserved.length);
        continue;
      }

      const pinned: string[] = [];
      const pinnedSet = new Set<string>();
      for (const id of pinnedAssignments[cellKey] || []) {
        if (memberIds.has(id) && !pinnedSet.has(id)) {
          pinnedSet.add(id);
          pinned.push(id);
          shiftCounts[id] = (shiftCounts[id] || 0) + 1;
          dayCounts[id][weekday] = (dayCounts[id][weekday] || 0) + 1;
        }
      }

      const remaining = Math.max(0, targetCount - pinned.length);
      if (remaining === 0) {
        assignments[cellKey] = pinned;
        shortages[cellKey] = 0;
        continue;
      }

      const { free } = getCellAvailability(members, targetWeeks, weekday, slot.sections);
      const remainingFree = free.filter((m) => !pinnedSet.has(m.id));
      pending.push({ cellKey, weekday, free: remainingFree, pinned, remaining });
    }
  }

  const memberFreeTotals = computeMemberFreeSlotCounts(
    members,
    slots,
    weekdays,
    targetWeeks,
    disabledCells
  );

  // MRV: schedule cells with fewer free candidates first so scarce slots are filled reliably
  pending.sort(
    (a, b) =>
      a.free.length - b.free.length ||
      hashTieBreak(a.cellKey, 'cell', shuffleSeed) - hashTieBreak(b.cellKey, 'cell', shuffleSeed)
  );

  for (const cell of pending) {
    const eligible = cell.free.filter(
      (m) => maxShiftsPerPerson <= 0 || (shiftCounts[m.id] || 0) < maxShiftsPerPerson
    );

    eligible.sort(
      (a, b) =>
        (shiftCounts[a.id] || 0) - (shiftCounts[b.id] || 0) ||
        (dayCounts[a.id]?.[cell.weekday] || 0) - (dayCounts[b.id]?.[cell.weekday] || 0) ||
        (memberFreeTotals[a.id] || 0) - (memberFreeTotals[b.id] || 0) ||
        hashTieBreak(a.id, cell.cellKey, shuffleSeed) -
          hashTieBreak(b.id, cell.cellKey, shuffleSeed)
    );

    const picked = eligible.slice(0, cell.remaining).map((m) => m.id);
    for (const id of picked) {
      shiftCounts[id] = (shiftCounts[id] || 0) + 1;
      dayCounts[id][cell.weekday] = (dayCounts[id][cell.weekday] || 0) + 1;
    }

    assignments[cell.cellKey] = [...cell.pinned, ...picked];
    shortages[cell.cellKey] = Math.max(0, cell.remaining - picked.length);
  }

  return {
    assignments,
    shortages,
    shiftCounts,
  };
}

/**
 * Computes signed day difference (b - a) between two YYYY-MM-DD dates; null if either is missing/invalid.
 */
export function computeTermDateDiffDays(a: string, b: string): number | null {
  const dtA = parseDateOnly(a);
  const dtB = parseDateOnly(b);
  if (!dtA || !dtB) return null;
  const utcA = Date.UTC(dtA.getFullYear(), dtA.getMonth(), dtA.getDate());
  const utcB = Date.UTC(dtB.getFullYear(), dtB.getMonth(), dtB.getDate());
  return Math.round((utcB - utcA) / 86_400_000);
}

function isZhCnLocaleOrBool(localeOrIsEn: string | boolean): boolean {
  if (typeof localeOrIsEn === 'boolean') return !localeOrIsEn;
  const lower = String(localeOrIsEn || '').trim().replace('_', '-').toLowerCase();
  return !/^(en|fr|ru|es|ar)(-|$)/.test(lower);
}

export function formatWeekdayWithDate(
  weekday: number,
  weekdayLabel: string,
  week: number,
  startDate: string | undefined,
  localeOrIsEn: string | boolean
): string {
  const base = parseDateOnly(startDate);
  if (!base) return weekdayLabel;
  const firstMonday = getFirstWeekMonday(base);
  const targetDate = new Date(
    firstMonday.getFullYear(),
    firstMonday.getMonth(),
    firstMonday.getDate() + (Math.max(1, week) - 1) * 7 + (weekday - 1)
  );
  const dateLabel = `${targetDate.getMonth() + 1}.${targetDate.getDate()}`;
  return isZhCnLocaleOrBool(localeOrIsEn)
    ? `${weekdayLabel}（${dateLabel}）`
    : `${weekdayLabel} (${dateLabel})`;
}
