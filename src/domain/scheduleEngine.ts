import type { CourseItem, TermConfig, TimeSlot } from '@/api/types';

const DAY_MS = 24 * 60 * 60 * 1000;

type CourseTone =
  | 'emerald'
  | 'blue'
  | 'violet'
  | 'amber'
  | 'rose'
  | 'cyan'
  | 'indigo'
  | 'teal'
  | 'orange'
  | 'lime'
  | 'couple';
type CourseOwnerRole = 'primary' | 'secondary';

const COURSE_TONES: CourseTone[] = [
  'emerald',
  'blue',
  'violet',
  'amber',
  'rose',
  'cyan',
  'indigo',
  'teal',
  'orange',
  'lime',
];
export const PRIMARY_COUPLE_TONES: CourseTone[] = [
  'emerald',
  'blue',
  'violet',
  'amber',
  'cyan',
  'indigo',
  'teal',
  'orange',
  'lime',
];

export interface CustomCourseItem {
  id: string;
  type: 'add' | 'override';
  targetHash: string;
  termId: string;
  name: string;
  location: string;
  teacher: string;
  weeks: number[];
  weekday: number;
  sections: number[];
  updatedAt: number;
}

export interface DisplayCourse extends CourseItem {
  rawId?: string;
  tone: CourseTone;
  customType?: 'add' | 'override';
  customId?: string;
  targetHash?: string;
  ownerRole?: CourseOwnerRole;
  ownerAccountId?: string;
  ownerName?: string;
  isSharedWithPartner?: boolean;
  sharedPartnerName?: string;
}

interface LargeSectionGroup {
  index: number;
  name: string;
  sections: number[];
  startTime: string;
  endTime: string;
}

export interface LargeSectionInfo {
  groups: LargeSectionGroup[];
  sectionToGroupIndex: Map<number, number>;
}

interface VirtualWeekBlockLayout {
  topRatio: number;
  bottomRatio: number;
  visibleTopRatio: number;
  visibleBottomRatio: number;
  timeLabel: string;
  clippedTop: boolean;
  clippedBottom: boolean;
}

export interface CourseClockRange {
  startMin: number;
  endMin: number;
  startTime: string;
  endTime: string;
}

export interface PlacedWeekBlock {
  key: string;
  course: DisplayCourse;
  courses: DisplayCourse[];
  courseGroups: SemesterCourseGroup[];
  gridColumn: number;
  rowStart: number;
  rowSpan: number;
  overlapCount: number;
  virtualLayout?: VirtualWeekBlockLayout;
}

export interface SemesterCourseGroup {
  key: string;
  name: string;
  courseCode?: string;
  tone: CourseTone;
  ownerRole?: CourseOwnerRole;
  ownerAccountId?: string;
  isSharedWithPartner: boolean;
  teachers: string[];
  hasUniformTeacher: boolean;
  courses: DisplayCourse[];
}

export function normalizeSortedNumbers(values: unknown): number[] {
  if (!Array.isArray(values)) return [];
  const nums = values
    .map((n) => parseInt(String(n), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  return Array.from(new Set(nums)).sort((a, b) => a - b);
}

export function parseDateOnly(dateStr?: string | null): Date | null {
  if (!dateStr) return null;
  const parts = String(dateStr).split('-').map(Number);
  if (parts.length !== 3) return null;
  const [y, m, d] = parts;
  if (!y || !m || !d) return null;
  const dt = new Date(y, m - 1, d);
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }
  return dt;
}

export function formatDateOnly(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffCalendarDays(target: Date, base: Date): number {
  const targetUtc = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  const baseUtc = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate());
  return Math.round((targetUtc - baseUtc) / DAY_MS);
}

export function isSundayFirstWeek(weekStartDay?: number | null): boolean {
  return weekStartDay === 7;
}

export function getVisibleWeekdays(showWeekend: boolean, sundayFirst = false): number[] {
  if (!showWeekend) return [1, 2, 3, 4, 5];
  return sundayFirst ? [7, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 7];
}

export function getFirstWeekStart(startDate: Date, sundayFirst = false): Date {
  const dayOfWeek = startDate.getDay();
  const offset = sundayFirst ? -dayOfWeek : dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  return new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + offset);
}

export function getFirstWeekMonday(startDate: Date): Date {
  return getFirstWeekStart(startDate, false);
}

function getTermWeekOneMonday(
  term: TermConfig | null | undefined,
  startDate: Date,
  sundayFirstOverride?: boolean
): Date {
  const sundayFirst = sundayFirstOverride ?? isSundayFirstWeek(term?.weekStartDay);
  const origin = getFirstWeekStart(startDate, sundayFirst);
  if (sundayFirst) {
    return new Date(origin.getFullYear(), origin.getMonth(), origin.getDate() + 1);
  }
  return origin;
}

export function computeTermWeekDelta(
  primaryTerm: TermConfig | null | undefined,
  partnerTerm: TermConfig | null | undefined,
  primarySundayFirst?: boolean,
  partnerSundayFirst?: boolean
): number {
  const primaryStart = parseDateOnly(primaryTerm?.startDate);
  const partnerStart = parseDateOnly(partnerTerm?.startDate);
  if (!primaryStart || !partnerStart) return 0;
  return Math.round(
    diffCalendarDays(
      getTermWeekOneMonday(primaryTerm, primaryStart, primarySundayFirst),
      getTermWeekOneMonday(partnerTerm, partnerStart, partnerSundayFirst)
    ) / 7
  );
}

export function getPartnerWeekShiftForWeekday(
  weekday: number,
  baseWeekDelta: number,
  primarySundayFirst = false,
  partnerSundayFirst = false
): number {
  if (weekday !== 7 || primarySundayFirst === partnerSundayFirst) {
    return baseWeekDelta;
  }
  return primarySundayFirst ? baseWeekDelta - 1 : baseWeekDelta + 1;
}

interface TermWeekInfo {
  week: number;
  dayOfWeek: number;
  outOfRange: boolean;
}

export function getTermWeekInfo(
  term: TermConfig | undefined | null,
  dateStr: string,
  sundayFirstOverride?: boolean
): TermWeekInfo | null {
  if (!term?.startDate) return null;
  const targetDate = parseDateOnly(dateStr);
  const startDate = parseDateOnly(term.startDate);
  if (!targetDate || !startDate) return null;

  const sundayFirst = sundayFirstOverride ?? isSundayFirstWeek(term.weekStartDay);
  const weekOrigin = getFirstWeekStart(startDate, sundayFirst);
  const diffDays = diffCalendarDays(targetDate, weekOrigin);
  const week = Math.floor(diffDays / 7) + 1;
  const rawDow = targetDate.getDay();
  const dayOfWeek = rawDow === 0 ? 7 : rawDow;
  const totalWeeks = Math.max(1, term.totalWeeks || 20);
  return {
    week,
    dayOfWeek,
    outOfRange: week < 1 || week > totalWeeks,
  };
}

export function getWeekDates(
  term: TermConfig | undefined | null,
  week: number,
  sundayFirstOverride?: boolean
): Record<number, { dateStr: string; label: string; month: number }> | null {
  if (!term?.startDate || week < 1) return null;
  const startDate = parseDateOnly(term.startDate);
  if (!startDate) return null;
  const sundayFirst = sundayFirstOverride ?? isSundayFirstWeek(term.weekStartDay);
  const weekOrigin = getFirstWeekStart(startDate, sundayFirst);
  const baseYear = weekOrigin.getFullYear();
  const baseMonth = weekOrigin.getMonth();
  const baseDate = weekOrigin.getDate();
  const weekOffset = (week - 1) * 7;
  const result: Record<number, { dateStr: string; label: string; month: number }> = {};
  const dayOrder = getVisibleWeekdays(true, sundayFirst);

  for (let idx = 0; idx < dayOrder.length; idx++) {
    const dt = new Date(baseYear, baseMonth, baseDate + weekOffset + idx);
    const month = dt.getMonth() + 1;
    const date = dt.getDate();
    result[dayOrder[idx]!] = {
      dateStr: formatDateOnly(dt),
      label: `${month}.${date}`,
      month,
    };
  }
  return result;
}

export function detectCurrentTermAndWeek(
  terms: TermConfig[],
  preferredTermId?: string,
  todayDateStr?: string,
  fallbackSundayFirst = false
): { termId: string; week: number } {
  if (!terms.length) return { termId: preferredTermId || '', week: 1 };

  const todayStr = todayDateStr || formatDateOnly(new Date());
  const candidates = terms.map((term) => {
    const sundayFirst =
      term.weekStartDay !== undefined ? isSundayFirstWeek(term.weekStartDay) : fallbackSundayFirst;
    const info = getTermWeekInfo(term, todayStr, sundayFirst);
    const week = info && !info.outOfRange ? info.week : term.currentWeek || 0;
    const startTs = parseDateOnly(term.startDate)?.getTime() ?? 0;
    return { termId: term.termId, week, startTs };
  });

  if (preferredTermId) {
    const preferred = candidates.find((c) => c.termId === preferredTermId);
    if (preferred) {
      return { termId: preferred.termId, week: preferred.week > 0 ? preferred.week : 1 };
    }
  }

  const inTerm = candidates
    .filter((c) => c.week > 0)
    .sort((a, b) => b.startTs - a.startTs);
  if (inTerm.length > 0) {
    return { termId: inTerm[0].termId, week: inTerm[0].week };
  }

  const sorted = [...candidates].sort((a, b) => b.startTs - a.startTs);
  return { termId: sorted[0].termId, week: 1 };
}

export function formatNumberRanges(values: number[], separator = ','): string {
  const sorted = normalizeSortedNumbers(values);
  if (!sorted.length) return '';

  const parts: string[] = [];
  let start = sorted[0];
  let prev = start;
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i];
    if (cur !== prev + 1) {
      parts.push(start === prev ? String(start) : `${start}-${prev}`);
      start = cur;
    }
    prev = cur;
  }
  return parts.join(separator);
}

const TONE_HUE: Record<CourseTone, number> = {
  rose: 350,
  orange: 24,
  amber: 42,
  lime: 84,
  emerald: 160,
  teal: 174,
  cyan: 190,
  blue: 217,
  indigo: 239,
  violet: 260,
  couple: 330,
};

function hash32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h = Math.imul(h ^ input.charCodeAt(i), 0x01000193);
  }
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function getCourseColorKey(course: { courseCode?: string; name?: string; id: string }): string {
  const code = String(course.courseCode || '').trim();
  if (code) return `code:${code}`;
  const name = String(course.name || '').trim();
  if (name) return `name:${name}`;
  return `id:${course.id}`;
}

function collectCourseCells(weekday: number, sections: number[]): number[] {
  if (!Number.isFinite(weekday) || weekday < 1 || weekday > 7) return [];
  const cells = new Set<number>();
  for (const sec of normalizeSortedNumbers(sections)) {
    const row = Math.ceil(sec / 2);
    if (row > 0 && row < 63) cells.add(weekday * 64 + row);
  }
  return Array.from(cells);
}

function assignTermCourseTones(
  termRemoteCourses: CourseItem[],
  termAdds: CustomCourseItem[],
  palette?: readonly CourseTone[]
): Map<string, CourseTone> {
  const colors = palette && palette.length > 0 ? palette : COURSE_TONES;
  const assigned = new Map<string, CourseTone>();

  const buildGroups = (
    list: Array<{ id: string; courseCode?: string; name?: string; weekday: number; sections: number[] }>,
    skip?: Set<string>
  ) => {
    const groups = new Map<string, Set<number>>();
    for (const c of list) {
      const key = getCourseColorKey(c);
      if (skip?.has(key)) continue;
      let set = groups.get(key);
      if (!set) groups.set(key, (set = new Set()));
      for (const cell of collectCourseCells(c.weekday, c.sections)) set.add(cell);
    }
    return Array.from(groups, ([key, set]) => ({
      key,
      cells: Array.from(set),
      hash: hash32(key),
    })).sort((a, b) => a.hash - b.hash || a.key.localeCompare(b.key));
  };

  const remoteGroups = buildGroups(termRemoteCourses);
  const addGroups = buildGroups(termAdds, new Set(remoteGroups.map((g) => g.key)));
  const n = colors.length;

  if (n === 1) {
    for (const g of remoteGroups) assigned.set(g.key, colors[0]);
    for (const g of addGroups) assigned.set(g.key, colors[0]);
    return assigned;
  }

  const closeMask = colors.map((t1, i) => {
    let mask = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const diff = Math.abs(TONE_HUE[t1] - TONE_HUE[colors[j]]);
      if (Math.min(diff, 360 - diff) < 32) mask |= 1 << j;
    }
    return mask;
  });

  const usage = new Uint16Array(n);
  const cellMask = new Map<number, number>();

  const colorGroupList = (groups: typeof remoteGroups) => {
    for (const { key, cells, hash } of groups) {
      let sameMask = 0;
      let adjMask = 0;
      for (const c of cells) {
        sameMask |= cellMask.get(c) ?? 0;
        adjMask |=
          (cellMask.get(c - 1) ?? 0) |
          (cellMask.get(c + 1) ?? 0) |
          (cellMask.get(c - 64) ?? 0) |
          (cellMask.get(c + 64) ?? 0);
      }

      const start = hash % n;
      let best = start;
      let bestCost = Number.POSITIVE_INFINITY;
      for (let step = 0; step < n; step++) {
        const idx = (start + step) % n;
        const bit = 1 << idx;
        const cost =
          (sameMask & bit ? 1000 : 0) +
          (adjMask & bit ? 200 : 0) +
          usage[idx] * 40 +
          (adjMask & closeMask[idx] ? 15 : 0);
        if (cost < bestCost) {
          bestCost = cost;
          best = idx;
          if (cost === 0) break;
        }
      }

      assigned.set(key, colors[best]);
      usage[best]++;
      const bit = 1 << best;
      for (const c of cells) {
        cellMask.set(c, (cellMask.get(c) ?? 0) | bit);
      }
    }
  };

  colorGroupList(remoteGroups);
  colorGroupList(addGroups);
  return assigned;
}

export function buildLargeSectionInfo(
  mergeableSections: string[] | undefined,
  timeSlots: TimeSlot[] | undefined
): LargeSectionInfo {
  const slots = timeSlots || [];
  const sorted = [...(mergeableSections || [])].sort(
    (a, b) => parseInt(a, 10) - parseInt(b, 10)
  );
  const rawGroups: Array<Omit<LargeSectionGroup, 'index'>> = [];
  const coveredSections = new Set<number>();

  for (const item of sorted) {
    const [sRaw, eRaw] = String(item).split('-');
    const startSection = parseInt(sRaw, 10);
    const endSection = parseInt(eRaw, 10);
    if (!Number.isFinite(startSection) || !Number.isFinite(endSection) || endSection < startSection) {
      continue;
    }
    const sections: number[] = [];
    for (let sec = startSection; sec <= endSection; sec++) {
      sections.push(sec);
      coveredSections.add(sec);
    }
    rawGroups.push({
      name: item,
      sections,
      startTime: slots.find((s) => s.section === startSection)?.start || '',
      endTime: slots.find((s) => s.section === endSection)?.end || '',
    });
  }

  if (rawGroups.length > 0) {
    const extraSections = Array.from(
      new Set(
        slots
          .map((s) => s.section)
          .filter((sec) => Number.isFinite(sec) && sec > 0 && !coveredSections.has(sec))
      )
    ).sort((a, b) => a - b);

    for (const sec of extraSections) {
      const slot = slots.find((s) => s.section === sec);
      rawGroups.push({
        name: String(sec),
        sections: [sec],
        startTime: slot?.start || '',
        endTime: slot?.end || '',
      });
    }
  }

  rawGroups.sort((a, b) => (a.sections[0] ?? 0) - (b.sections[0] ?? 0));
  const groups: LargeSectionGroup[] = [];
  const sectionToGroupIndex = new Map<number, number>();
  for (const g of rawGroups) {
    const idx = groups.length;
    groups.push({ ...g, index: idx });
    for (const sec of g.sections) {
      sectionToGroupIndex.set(sec, idx);
    }
  }

  return { groups, sectionToGroupIndex };
}

export function compareCourses(a: CourseItem, b: CourseItem): number {
  if (a.weekday !== b.weekday) return a.weekday - b.weekday;
  const aSec = a.sections?.[0] ?? 0;
  const bSec = b.sections?.[0] ?? 0;
  if (aSec !== bSec) return aSec - bSec;
  const aWeek = a.weeks?.[0] ?? 0;
  const bWeek = b.weeks?.[0] ?? 0;
  if (aWeek !== bWeek) return aWeek - bWeek;
  return String(a.id).localeCompare(String(b.id));
}

export function mergeCoursesForTerm(
  remoteCourses: CourseItem[],
  customItems: CustomCourseItem[],
  termId: string,
  opts?: { tonePalette?: readonly CourseTone[] }
): DisplayCourse[] {
  const tonePalette = opts?.tonePalette;
  const overridesByTarget = new Map<string, CustomCourseItem>();
  const adds: CustomCourseItem[] = [];
  const termRemoteCourses: CourseItem[] = [];

  for (const item of customItems) {
    if (item.termId !== termId) continue;
    if (item.type === 'override' && item.targetHash) {
      overridesByTarget.set(item.targetHash, item);
    } else if (item.type === 'add') {
      adds.push(item);
    }
  }

  for (const course of remoteCourses) {
    if (course.termId === termId) {
      termRemoteCourses.push(course);
    }
  }

  const toneByKey = assignTermCourseTones(termRemoteCourses, adds, tonePalette);
  const fallbackTone = (tonePalette && tonePalette[0]) || COURSE_TONES[0];
  const merged: DisplayCourse[] = [];

  for (const course of termRemoteCourses) {
    const courseTone = toneByKey.get(getCourseColorKey(course)) || fallbackTone;
    const override = overridesByTarget.get(course.id);
    if (override) {
      const remoteSections = normalizeSortedNumbers(course.sections);
      const overrideSections = normalizeSortedNumbers(override.sections);
      const sectionsChanged =
        remoteSections.length !== overrideSections.length ||
        remoteSections.some((s, idx) => s !== overrideSections[idx]);

      merged.push({
        ...course,
        name: override.name,
        location: override.location,
        teacher: override.teacher,
        weeks: override.weeks,
        weekday: override.weekday,
        sections: override.sections,
        startTime: sectionsChanged ? undefined : course.startTime,
        endTime: sectionsChanged ? undefined : course.endTime,
        tone: courseTone,
        customType: 'override',
        customId: override.id,
        targetHash: course.id,
      });
    } else {
      merged.push({
        ...course,
        tone: courseTone,
      });
    }
  }

  for (const added of adds) {
    merged.push({
      id: added.id,
      termId: added.termId,
      name: added.name,
      teacher: added.teacher,
      location: added.location,
      weekday: added.weekday,
      sections: added.sections,
      weeks: added.weeks,
      tone: toneByKey.get(getCourseColorKey(added)) || fallbackTone,
      customType: 'add',
      customId: added.id,
    });
  }

  merged.sort(compareCourses);
  return merged;
}

function getCourseVisualSignature(course: DisplayCourse, weekShift = 0): string {
  const normText = (val?: string) => String(val ?? '').trim();
  const sections = normalizeSortedNumbers(course.sections).join(',');
  const rawWeeks = normalizeSortedNumbers(course.weeks);
  const shiftedWeeks =
    weekShift === 0 ? rawWeeks : rawWeeks.map((w) => w - weekShift);
  return [
    normText(course.name),
    normText(course.location),
    normText(course.teacher),
    String(course.weekday || 0),
    sections,
    shiftedWeeks.join(','),
  ].join('\u0001');
}

export function mergeCoupleDisplayCourses(
  primaryCourses: DisplayCourse[],
  partnerCourses: DisplayCourse[],
  partnerWeekDelta = 0,
  primarySundayFirst = false,
  partnerSundayFirst = false
): { primary: DisplayCourse[]; partner: DisplayCourse[] } {
  if (primaryCourses.length === 0 || partnerCourses.length === 0) {
    return { primary: primaryCourses, partner: partnerCourses };
  }

  const partnerBySig = new Map<string, number[]>();
  partnerCourses.forEach((course, idx) => {
    const weekShift = getPartnerWeekShiftForWeekday(
      course.weekday,
      partnerWeekDelta,
      primarySundayFirst,
      partnerSundayFirst
    );
    const sig = getCourseVisualSignature(course, weekShift);
    const queue = partnerBySig.get(sig);
    if (queue) queue.push(idx);
    else partnerBySig.set(sig, [idx]);
  });

  const consumedPartnerIndices = new Set<number>();
  const primary = primaryCourses.map((course) => {
    const sig = getCourseVisualSignature(course, 0);
    const queue = partnerBySig.get(sig);
    if (!queue || queue.length === 0) return course;
    const matchIdx = queue.shift()!;
    consumedPartnerIndices.add(matchIdx);
    const matchedPartner = partnerCourses[matchIdx];
    return {
      ...course,
      isSharedWithPartner: true,
      sharedPartnerName: matchedPartner.ownerName,
    };
  });

  if (consumedPartnerIndices.size === 0) {
    return { primary: primaryCourses, partner: partnerCourses };
  }

  const partner = partnerCourses.filter((_, idx) => !consumedPartnerIndices.has(idx));
  return { primary, partner };
}

export function computeContiguousSpans(sections: number[]): Array<{ start: number; span: number }> {
  const sorted = normalizeSortedNumbers(sections);
  if (!sorted.length) return [];
  const spans: Array<{ start: number; span: number }> = [];
  let start = sorted[0];
  let count = 1;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === sorted[i - 1] + 1) {
      count++;
    } else {
      spans.push({ start, span: count });
      start = sorted[i];
      count = 1;
    }
  }
  spans.push({ start, span: count });
  return spans;
}

function parseClockMinutes(timeStr?: string): number | null {
  if (!timeStr) return null;
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(timeStr).trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function formatClockMinutes(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function resolveCourseClockRange(
  course: DisplayCourse,
  primarySlots: TimeSlot[],
  partnerSlots?: TimeSlot[]
): CourseClockRange | null {
  const isSecondary = course.ownerRole === 'secondary';
  const slots = isSecondary && partnerSlots && partnerSlots.length > 0 ? partnerSlots : primarySlots;

  const directStart = parseClockMinutes(course.startTime);
  const directEnd = parseClockMinutes(course.endTime);
  if (directStart !== null && directEnd !== null && directEnd > directStart) {
    return {
      startMin: directStart,
      endMin: directEnd,
      startTime: formatClockMinutes(directStart),
      endTime: formatClockMinutes(directEnd),
    };
  }

  const secs = normalizeSortedNumbers(course.sections);
  if (secs.length === 0) return null;
  const firstSlot = slots.find((s) => s.section === secs[0]);
  const lastSlot = slots.find((s) => s.section === secs[secs.length - 1]);
  if (!firstSlot || !lastSlot) return null;

  const startMin = parseClockMinutes(firstSlot.start);
  const endMin = parseClockMinutes(lastSlot.end);
  if (startMin === null || endMin === null || endMin <= startMin) return null;

  return {
    startMin,
    endMin,
    startTime: formatClockMinutes(startMin),
    endTime: formatClockMinutes(endMin),
  };
}

export function compareCoursesByClock(
  a: DisplayCourse,
  b: DisplayCourse,
  primarySlots: TimeSlot[],
  partnerSlots?: TimeSlot[]
): number {
  if (a.weekday !== b.weekday) return a.weekday - b.weekday;
  const aStart =
    resolveCourseClockRange(a, primarySlots, partnerSlots)?.startMin ?? (a.sections?.[0] ?? 0) * 60;
  const bStart =
    resolveCourseClockRange(b, primarySlots, partnerSlots)?.startMin ?? (b.sections?.[0] ?? 0) * 60;
  if (aStart !== bStart) return aStart - bStart;
  const baseCmp = compareCourses(a, b);
  if (baseCmp !== 0) return baseCmp;
  return (a.ownerRole === 'secondary' ? 1 : 0) - (b.ownerRole === 'secondary' ? 1 : 0);
}

export function computeSharedFreeClockRanges(
  courses: DisplayCourse[],
  primarySlots: TimeSlot[],
  partnerSlots?: TimeSlot[],
  minDurationMinutes = 30
): Array<{ startTime: string; endTime: string; durationMinutes: number }> {
  let windowStart = Number.POSITIVE_INFINITY;
  let windowEnd = Number.NEGATIVE_INFINITY;
  for (const s of primarySlots) {
    const startMin = parseClockMinutes(s.start);
    const endMin = parseClockMinutes(s.end);
    if (startMin !== null && startMin < windowStart) windowStart = startMin;
    if (endMin !== null && endMin > windowEnd) windowEnd = endMin;
  }
  if (!Number.isFinite(windowStart) || !Number.isFinite(windowEnd) || windowEnd <= windowStart) {
    return [];
  }

  const busy: Array<{ start: number; end: number }> = [];
  for (const course of courses) {
    const range = resolveCourseClockRange(course, primarySlots, partnerSlots);
    if (!range) continue;
    const start = Math.max(windowStart, range.startMin);
    const end = Math.min(windowEnd, range.endMin);
    if (end > start) {
      busy.push({ start, end });
    }
  }

  busy.sort((a, b) => a.start - b.start || a.end - b.end);
  const mergedBusy: Array<{ start: number; end: number }> = [];
  for (const item of busy) {
    const prev = mergedBusy[mergedBusy.length - 1];
    if (prev && item.start <= prev.end) {
      if (item.end > prev.end) prev.end = item.end;
    } else {
      mergedBusy.push({ ...item });
    }
  }

  const free: Array<{ startTime: string; endTime: string; durationMinutes: number }> = [];
  let cursor = windowStart;
  for (const block of mergedBusy) {
    if (block.start > cursor) {
      const durationMinutes = block.start - cursor;
      if (durationMinutes >= minDurationMinutes) {
        free.push({
          startTime: formatClockMinutes(cursor),
          endTime: formatClockMinutes(block.start),
          durationMinutes,
        });
      }
    }
    if (block.end > cursor) cursor = block.end;
  }
  if (windowEnd > cursor) {
    const durationMinutes = windowEnd - cursor;
    if (durationMinutes >= minDurationMinutes) {
      free.push({
        startTime: formatClockMinutes(cursor),
        endTime: formatClockMinutes(windowEnd),
        durationMinutes,
      });
    }
  }
  return free;
}

function resolveSpanStartMinutes(
  course: DisplayCourse,
  firstSection: number,
  isFirstSpan: boolean,
  timeSlots: TimeSlot[]
): number {
  if (isFirstSpan && course.startTime) {
    const direct = parseClockMinutes(course.startTime);
    if (direct !== null) return direct;
  }
  const slotStart = parseClockMinutes(timeSlots.find((s) => s.section === firstSection)?.start);
  if (slotStart !== null) return slotStart;
  return firstSection * 60;
}

interface RawGridSpan {
  course: DisplayCourse;
  gridColumn: number;
  rowStart: number;
  rowSpan: number;
  rowEnd: number;
  firstSection: number;
  startMinutes: number;
  firstWeek: number;
}

function compareGridSpans(a: RawGridSpan, b: RawGridSpan): number {
  const aSecondary = a.course.ownerRole === 'secondary' ? 1 : 0;
  const bSecondary = b.course.ownerRole === 'secondary' ? 1 : 0;
  if (aSecondary !== bSecondary) return aSecondary - bSecondary;
  if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
  if (a.rowStart !== b.rowStart) return a.rowStart - b.rowStart;
  if (a.firstSection !== b.firstSection) return a.firstSection - b.firstSection;
  if (a.firstWeek !== b.firstWeek) return a.firstWeek - b.firstWeek;
  if (a.rowSpan !== b.rowSpan) return b.rowSpan - a.rowSpan;
  return String(a.course.id).localeCompare(String(b.course.id));
}

function placeGridCourses(params: {
  courses: DisplayCourse[];
  visibleDayCount: number;
  sundayFirst?: boolean;
  useLargeSection: boolean;
  largeSectionInfo: LargeSectionInfo;
  timeSlots: TimeSlot[];
}): PlacedWeekBlock[] {
  const { courses, visibleDayCount, sundayFirst, useLargeSection, largeSectionInfo, timeSlots } = params;
  const visibleWeekdays = getVisibleWeekdays(visibleDayCount >= 7, Boolean(sundayFirst));
  const weekdayToCol = new Map<number, number>(visibleWeekdays.map((wd, idx) => [wd, idx + 2]));
  const byCol = new Map<number, RawGridSpan[]>();

  for (const course of courses) {
    const gridColumn = weekdayToCol.get(course.weekday);
    if (gridColumn === undefined) continue;

    const sortedSections = normalizeSortedNumbers(course.sections);
    const firstWeek = normalizeSortedNumbers(course.weeks)[0] ?? Number.MAX_SAFE_INTEGER;

    const pushColSpan = (span: RawGridSpan) => {
      const list = byCol.get(gridColumn);
      if (list) list.push(span);
      else byCol.set(gridColumn, [span]);
    };

    if (useLargeSection) {
      const uniqueGroupIndices: number[] = [];
      const minSectionByGroup = new Map<number, number>();
      for (const sec of sortedSections) {
        const gIdx = largeSectionInfo.sectionToGroupIndex.get(sec);
        if (gIdx === undefined) continue;
        if (!minSectionByGroup.has(gIdx)) {
          uniqueGroupIndices.push(gIdx);
          minSectionByGroup.set(gIdx, sec);
        }
      }
      const spans = computeContiguousSpans(uniqueGroupIndices.map((g) => g + 1));
      spans.forEach((sp, sIdx) => {
        const firstSection = minSectionByGroup.get(sp.start - 1) ?? sortedSections[0] ?? sp.start;
        pushColSpan({
          course,
          gridColumn,
          rowStart: sp.start,
          rowSpan: sp.span,
          rowEnd: sp.start + sp.span - 1,
          firstSection,
          startMinutes: resolveSpanStartMinutes(course, firstSection, sIdx === 0, timeSlots),
          firstWeek,
        });
      });
    } else {
      const spans = computeContiguousSpans(sortedSections);
      spans.forEach((sp, sIdx) => {
        const firstSection = sp.start;
        pushColSpan({
          course,
          gridColumn,
          rowStart: sp.start,
          rowSpan: sp.span,
          rowEnd: sp.start + sp.span - 1,
          firstSection,
          startMinutes: resolveSpanStartMinutes(course, firstSection, sIdx === 0, timeSlots),
          firstWeek,
        });
      });
    }
  }

  const result: PlacedWeekBlock[] = [];

  for (const colSpans of byCol.values()) {
    colSpans.sort(compareGridSpans);
    const visiblePrimaries: RawGridSpan[] = [];

    for (const span of colSpans) {
      const overlapsVisible = visiblePrimaries.some(
        (p) => span.rowStart <= p.rowEnd && span.rowEnd >= p.rowStart
      );
      if (!overlapsVisible) {
        visiblePrimaries.push(span);
      }
    }

    for (const primary of visiblePrimaries) {
      const seenIds = new Set<string>();
      const overlappingCourses: DisplayCourse[] = [];
      for (const span of colSpans) {
        if (span.rowStart <= primary.rowEnd && span.rowEnd >= primary.rowStart) {
          if (!seenIds.has(span.course.id)) {
            seenIds.add(span.course.id);
            overlappingCourses.push(span.course);
          }
        }
      }

      const courseGroups = groupSemesterCourses(overlappingCourses);

      result.push({
        key: `${primary.course.id}:${primary.rowStart}:${primary.rowSpan}`,
        course: primary.course,
        courses: overlappingCourses,
        courseGroups,
        gridColumn: primary.gridColumn,
        rowStart: primary.rowStart,
        rowSpan: primary.rowSpan,
        overlapCount: courseGroups.length,
      });
    }
  }

  result.sort((a, b) => a.gridColumn - b.gridColumn || a.rowStart - b.rowStart);
  return result;
}

interface RowAnchor {
  startMin: number;
  endMin: number;
}

interface RawVirtualSpan {
  course: DisplayCourse;
  gridColumn: number;
  topRatio: number;
  bottomRatio: number;
  startMinutes: number;
  firstSection: number;
  firstWeek: number;
  timeLabel: string;
  clippedTop: boolean;
  clippedBottom: boolean;
}

function buildRowAnchors(
  useLargeSection: boolean,
  largeSectionInfo: LargeSectionInfo,
  timeSlots: TimeSlot[]
): RowAnchor[] | null {
  const anchors: RowAnchor[] = [];
  if (useLargeSection) {
    for (const g of largeSectionInfo.groups) {
      const firstSec = g.sections[0];
      const lastSec = g.sections[g.sections.length - 1];
      const startStr = g.startTime || timeSlots.find((s) => s.section === firstSec)?.start || '';
      const endStr = g.endTime || timeSlots.find((s) => s.section === lastSec)?.end || '';
      const startMin = parseClockMinutes(startStr);
      const endMin = parseClockMinutes(endStr);
      if (startMin === null || endMin === null || endMin <= startMin) return null;
      anchors.push({ startMin, endMin });
    }
  } else {
    for (const slot of timeSlots) {
      const startMin = parseClockMinutes(slot.start);
      const endMin = parseClockMinutes(slot.end);
      if (startMin === null || endMin === null || endMin <= startMin) return null;
      anchors.push({ startMin, endMin });
    }
  }
  return anchors.length > 0 ? anchors : null;
}

function subtractRatioIntervals(
  start: number,
  end: number,
  occluders: Array<{ start: number; end: number }>
): { start: number; end: number } | null {
  let slices: Array<{ start: number; end: number }> = [{ start, end }];
  for (const occ of occluders) {
    const nextSlices: Array<{ start: number; end: number }> = [];
    for (const s of slices) {
      if (occ.end <= s.start + 1e-4 || occ.start >= s.end - 1e-4) {
        nextSlices.push(s);
      } else {
        if (occ.start > s.start + 1e-4) {
          nextSlices.push({ start: s.start, end: occ.start });
        }
        if (occ.end < s.end - 1e-4) {
          nextSlices.push({ start: occ.end, end: s.end });
        }
      }
    }
    slices = nextSlices;
    if (slices.length === 0) break;
  }
  let best: { start: number; end: number } | null = null;
  let bestLen = 0;
  for (const s of slices) {
    const len = s.end - s.start;
    if (len > bestLen) {
      bestLen = len;
      best = s;
    }
  }
  return best;
}

export function placeWeekGridBlocks(params: {
  courses: DisplayCourse[];
  visibleDayCount: number;
  sundayFirst?: boolean;
  useLargeSection: boolean;
  largeSectionInfo: LargeSectionInfo;
  timeSlots: TimeSlot[];
  partnerVirtualMode?: boolean;
  partnerTimeSlots?: TimeSlot[];
}): PlacedWeekBlock[] {
  const {
    courses,
    visibleDayCount,
    sundayFirst,
    useLargeSection,
    largeSectionInfo,
    timeSlots,
    partnerVirtualMode,
    partnerTimeSlots,
  } = params;

  if (!partnerVirtualMode) {
    return placeGridCourses({
      courses,
      visibleDayCount,
      sundayFirst,
      useLargeSection,
      largeSectionInfo,
      timeSlots,
    });
  }

  const rowAnchors = buildRowAnchors(useLargeSection, largeSectionInfo, timeSlots);
  if (!rowAnchors) {
    return placeGridCourses({
      courses,
      visibleDayCount,
      sundayFirst,
      useLargeSection,
      largeSectionInfo,
      timeSlots,
    });
  }

  const rowCount = rowAnchors.length;
  const windowStartMin = rowAnchors[0].startMin;
  const windowEndMin = rowAnchors[rowCount - 1].endMin;

  const mapMinuteToRatio = (min: number): number => {
    if (min <= windowStartMin) return 0;
    if (min >= windowEndMin) return 1;
    for (let i = 0; i < rowCount; i++) {
      const anchor = rowAnchors[i];
      if (min <= anchor.endMin) {
        if (min < anchor.startMin) return i / rowCount;
        const frac = (min - anchor.startMin) / Math.max(1, anchor.endMin - anchor.startMin);
        return (i + frac) / rowCount;
      }
      if (i + 1 < rowCount && min < rowAnchors[i + 1].startMin) {
        return (i + 1) / rowCount;
      }
    }
    return 1;
  };

  const primaryCourses = courses.filter((c) => c.ownerRole !== 'secondary');
  const partnerCourses = courses.filter((c) => c.ownerRole === 'secondary');

  const primaryBlocks = placeGridCourses({
    courses: primaryCourses,
    visibleDayCount,
    sundayFirst,
    useLargeSection,
    largeSectionInfo,
    timeSlots,
  });

  const visibleWeekdays = getVisibleWeekdays(visibleDayCount >= 7, Boolean(sundayFirst));
  const weekdayToCol = new Map<number, number>(visibleWeekdays.map((wd, idx) => [wd, idx + 2]));
  const partnerSlots = partnerTimeSlots && partnerTimeSlots.length > 0 ? partnerTimeSlots : timeSlots;
  const virtualSpansByCol = new Map<number, RawVirtualSpan[]>();

  for (const course of partnerCourses) {
    const gridColumn = weekdayToCol.get(course.weekday);
    if (gridColumn === undefined) continue;
    const sortedSections = normalizeSortedNumbers(course.sections);
    const spans = computeContiguousSpans(sortedSections);
    if (spans.length === 0) continue;
    const firstWeek = normalizeSortedNumbers(course.weeks)[0] ?? Number.MAX_SAFE_INTEGER;

    for (let sIdx = 0; sIdx < spans.length; sIdx++) {
      const sp = spans[sIdx];
      let startMin: number | null = null;
      let endMin: number | null = null;

      if (spans.length === 1 && course.startTime && course.endTime) {
        const directStart = parseClockMinutes(course.startTime);
        const directEnd = parseClockMinutes(course.endTime);
        if (directStart !== null && directEnd !== null && directEnd > directStart) {
          startMin = directStart;
          endMin = directEnd;
        }
      }

      if (startMin === null || endMin === null) {
        const firstSlot = partnerSlots.find((s) => s.section === sp.start);
        const lastSlot = partnerSlots.find((s) => s.section === sp.start + sp.span - 1);
        const slotStart = parseClockMinutes(firstSlot?.start);
        const slotEnd = parseClockMinutes(lastSlot?.end);
        if (slotStart === null || slotEnd === null || slotEnd <= slotStart) {
          continue;
        }
        startMin = slotStart;
        endMin = slotEnd;
      }

      if (endMin <= windowStartMin || startMin >= windowEndMin) {
        continue;
      }

      const topRatio = mapMinuteToRatio(startMin);
      const bottomRatio = mapMinuteToRatio(endMin);
      if (bottomRatio - topRatio <= 1e-4) {
        continue;
      }

      const list = virtualSpansByCol.get(gridColumn) || [];
      list.push({
        course,
        gridColumn,
        topRatio,
        bottomRatio,
        startMinutes: startMin,
        firstSection: sp.start,
        firstWeek,
        timeLabel: `${formatClockMinutes(startMin)}–${formatClockMinutes(endMin)}`,
        clippedTop: startMin < windowStartMin,
        clippedBottom: endMin > windowEndMin,
      });
      virtualSpansByCol.set(gridColumn, list);
    }
  }

  const primaryIntervalsByCol = new Map<number, Array<{ start: number; end: number }>>();
  for (const pb of primaryBlocks) {
    const pTop = (pb.rowStart - 1) / rowCount;
    const pBottom = (pb.rowStart - 1 + pb.rowSpan) / rowCount;

    const pList = primaryIntervalsByCol.get(pb.gridColumn) || [];
    pList.push({ start: pTop, end: pBottom });
    primaryIntervalsByCol.set(pb.gridColumn, pList);

    const colVirtuals = virtualSpansByCol.get(pb.gridColumn);
    if (colVirtuals && colVirtuals.length > 0) {
      const seenIds = new Set(pb.courses.map((c) => c.id));
      let added = false;
      for (const sp of colVirtuals) {
        if (Math.min(sp.bottomRatio, pBottom) - Math.max(sp.topRatio, pTop) > 1e-4) {
          if (!seenIds.has(sp.course.id)) {
            seenIds.add(sp.course.id);
            pb.courses.push(sp.course);
            added = true;
          }
        }
      }
      if (added) {
        pb.courseGroups = groupSemesterCourses(pb.courses);
        pb.overlapCount = pb.courseGroups.length;
      }
    }
  }

  const virtualBlocks: PlacedWeekBlock[] = [];

  for (const [gridColumn, colSpans] of virtualSpansByCol.entries()) {
    colSpans.sort(
      (a, b) =>
        a.startMinutes - b.startMinutes ||
        a.firstSection - b.firstSection ||
        a.firstWeek - b.firstWeek ||
        b.bottomRatio - b.topRatio - (a.bottomRatio - a.topRatio) ||
        String(a.course.id).localeCompare(String(b.course.id))
    );

    const visiblePrimaries: RawVirtualSpan[] = [];
    for (const span of colSpans) {
      const overlapsVisible = visiblePrimaries.some(
        (vp) => Math.min(span.bottomRatio, vp.bottomRatio) - Math.max(span.topRatio, vp.topRatio) > 1e-4
      );
      if (!overlapsVisible) {
        visiblePrimaries.push(span);
      }
    }

    const colOccludingPrimaries = primaryIntervalsByCol.get(gridColumn) || [];

    for (const vp of visiblePrimaries) {
      const seenIds = new Set<string>();
      const overlappingCourses: DisplayCourse[] = [];
      for (const span of colSpans) {
        if (Math.min(span.bottomRatio, vp.bottomRatio) - Math.max(span.topRatio, vp.topRatio) > 1e-4) {
          if (!seenIds.has(span.course.id)) {
            seenIds.add(span.course.id);
            overlappingCourses.push(span.course);
          }
        }
      }

      const bestSlice = subtractRatioIntervals(vp.topRatio, vp.bottomRatio, colOccludingPrimaries);
      if (!bestSlice) continue;

      const sliceLen = bestSlice.end - bestSlice.start;
      const wasOccluded =
        bestSlice.start > vp.topRatio + 1e-4 || bestSlice.end < vp.bottomRatio - 1e-4;
      if (sliceLen < (wasOccluded ? 0.035 : 0.015)) {
        continue;
      }

      const courseGroups = groupSemesterCourses(overlappingCourses);
      virtualBlocks.push({
        key: `virtual:${vp.course.id}:${Math.round(vp.topRatio * 1000)}:${Math.round(vp.bottomRatio * 1000)}`,
        course: vp.course,
        courses: overlappingCourses,
        courseGroups,
        gridColumn,
        rowStart: 1,
        rowSpan: 1,
        overlapCount: courseGroups.length,
        virtualLayout: {
          topRatio: vp.topRatio,
          bottomRatio: vp.bottomRatio,
          visibleTopRatio: bestSlice.start,
          visibleBottomRatio: bestSlice.end,
          timeLabel: vp.timeLabel,
          clippedTop: vp.clippedTop || bestSlice.start > vp.topRatio + 1e-4,
          clippedBottom: vp.clippedBottom || bestSlice.end < vp.bottomRatio - 1e-4,
        },
      });
    }
  }

  const combined = [...primaryBlocks, ...virtualBlocks];
  combined.sort((a, b) => {
    if (a.gridColumn !== b.gridColumn) return a.gridColumn - b.gridColumn;
    const aTop = a.virtualLayout ? a.virtualLayout.visibleTopRatio : (a.rowStart - 1) / rowCount;
    const bTop = b.virtualLayout ? b.virtualLayout.visibleTopRatio : (b.rowStart - 1) / rowCount;
    if (Math.abs(aTop - bTop) > 1e-6) return aTop - bTop;
    return (a.course.ownerRole === 'secondary' ? 1 : 0) - (b.course.ownerRole === 'secondary' ? 1 : 0);
  });
  return combined;
}

function getSemesterCourseGroupKey(course: DisplayCourse): string {
  const ownerScope = course.ownerAccountId || course.ownerRole || 'primary';
  const normName = String(course.name || '').trim();
  const normCode = String(course.courseCode || '').trim();
  const normTeacher = String(course.teacher || '').trim();

  if (normCode) {
    return `${ownerScope}\u0001code:${normCode}\u0001${normName}`;
  }
  if (normName) {
    return `${ownerScope}\u0001name:${normName}\u0001${normTeacher}`;
  }
  return `${ownerScope}\u0001id:${course.id}`;
}

export function groupSemesterCourses(courses: DisplayCourse[]): SemesterCourseGroup[] {
  const buckets = new Map<string, DisplayCourse[]>();

  for (const course of courses) {
    const key = getSemesterCourseGroupKey(course);
    const list = buckets.get(key);
    if (list) list.push(course);
    else buckets.set(key, [course]);
  }

  const groups: SemesterCourseGroup[] = [];
  for (const [key, list] of buckets.entries()) {
    const groupCourses = [...list].sort(compareCourses);
    const primary = groupCourses[0];
    const teachers: string[] = [];
    const seenTeachers = new Set<string>();

    for (const item of groupCourses) {
      const teacher = String(item.teacher || '').trim();
      if (teacher && !seenTeachers.has(teacher)) {
        seenTeachers.add(teacher);
        teachers.push(teacher);
      }
    }

    const hasUniformTeacher =
      teachers.length === 1 &&
      groupCourses.every((c) => String(c.teacher || '').trim() === teachers[0]);
    const isSharedWithPartner = groupCourses.some((c) => Boolean(c.isSharedWithPartner));

    groups.push({
      key,
      name: primary.name,
      courseCode: primary.courseCode,
      tone: primary.tone,
      ownerRole: primary.ownerRole,
      ownerAccountId: primary.ownerAccountId,
      isSharedWithPartner,
      teachers,
      hasUniformTeacher,
      courses: groupCourses,
    });
  }

  return groups;
}
