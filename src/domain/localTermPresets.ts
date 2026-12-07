import type { ScheduleResponse, TermConfig, TimeSlot, WeekStartDay } from '@/api/types';
import { formatDateOnly, getFirstWeekStart, parseDateOnly } from '@/domain/scheduleEngine';
import type { LocalTermsStoredSection } from '@/platform/localDataStore';

export const LOCAL_SCHOOL_ID = 'local';
type LocalTimeSlotPresetKey = 'standard10' | 'standard12';

const STANDARD_10_SLOTS: TimeSlot[] = [
  { section: 1, start: '08:00', end: '08:45', periodGroup: 1 },
  { section: 2, start: '08:55', end: '09:40', periodGroup: 1 },
  { section: 3, start: '10:00', end: '10:45', periodGroup: 2 },
  { section: 4, start: '10:55', end: '11:40', periodGroup: 2 },
  { section: 5, start: '14:00', end: '14:45', periodGroup: 3 },
  { section: 6, start: '14:55', end: '15:40', periodGroup: 3 },
  { section: 7, start: '16:00', end: '16:45', periodGroup: 4 },
  { section: 8, start: '16:55', end: '17:40', periodGroup: 4 },
  { section: 9, start: '19:00', end: '19:45', periodGroup: 5 },
  { section: 10, start: '19:55', end: '20:40', periodGroup: 5 },
];

const STANDARD_12_EXTRA_SLOTS: TimeSlot[] = [
  { section: 11, start: '20:50', end: '21:35', periodGroup: 6 },
  { section: 12, start: '21:45', end: '22:30', periodGroup: 6 },
];

export function cloneTimeSlots(slots: TimeSlot[]): TimeSlot[] {
  return slots.map((s) => ({
    section: s.section,
    start: s.start,
    end: s.end,
    periodGroup: s.periodGroup,
  }));
}

export function buildDefaultMergeableSections(count: number): string[] {
  const result: string[] = [];
  for (let i = 1; i + 1 <= count; i += 2) {
    result.push(`${i}-${i + 1}`);
  }
  return result;
}

export function getPresetTimeSlots(preset: LocalTimeSlotPresetKey): {
  timeSlots: TimeSlot[];
  mergeableSections: string[];
} {
  const base =
    preset === 'standard12'
      ? [...STANDARD_10_SLOTS, ...STANDARD_12_EXTRA_SLOTS]
      : STANDARD_10_SLOTS;
  return {
    timeSlots: cloneTimeSlots(base),
    mergeableSections: buildDefaultMergeableSections(base.length),
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function minutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${pad2(hh)}:${pad2(mm)}`;
}

function parseHHMM(val: unknown): number | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isValidTimeHHMM(val: unknown): val is string {
  return parseHHMM(val) !== null;
}

export function buildNextTimeSlot(existing: TimeSlot[]): TimeSlot {
  const nextSection = existing.length + 1;
  const periodGroup = Math.ceil(nextSection / 2);
  if (existing.length === 0) {
    return { section: 1, start: '08:00', end: '08:45', periodGroup: 1 };
  }
  const last = existing[existing.length - 1]!;
  const lastEndMin = parseHHMM(last.end) ?? 20 * 60 + 40;
  const startMin = Math.min(23 * 60 + 40, lastEndMin + 10);
  const endMin = Math.min(23 * 60 + 59, startMin + 45);
  return {
    section: nextSection,
    start: minutesToHHMM(startMin),
    end: minutesToHHMM(endMin),
    periodGroup,
  };
}

export function formatLocalDate(dt: Date): string {
  return formatDateOnly(dt);
}

export function parseLocalDate(dateStr: unknown): Date | null {
  return typeof dateStr === 'string' ? parseDateOnly(dateStr.trim()) : null;
}

export function alignDateToWeekStart(dateStr: string, weekStartDay: WeekStartDay = 1): string {
  const dt = parseLocalDate(dateStr) ?? new Date();
  return formatDateOnly(getFirstWeekStart(dt, weekStartDay === 7));
}

function inferDefaultLocalTermMeta(today = new Date()): {
  termId: string;
  name: string;
  startDate: string;
  totalWeeks: number;
} {
  const year = today.getFullYear();
  const month = today.getMonth() + 1;
  const startDate = alignDateToWeekStart(formatLocalDate(today), 1);
  if (month >= 2 && month <= 7) {
    return {
      termId: `${year - 1}-${year}-2`,
      name: '',
      startDate,
      totalWeeks: 20,
    };
  }
  if (month >= 8) {
    return {
      termId: `${year}-${year + 1}-1`,
      name: '',
      startDate,
      totalWeeks: 20,
    };
  }
  return {
    termId: `${year - 1}-${year}-1`,
    name: '',
    startDate,
    totalWeeks: 20,
  };
}

function createLocalTermId(existingTermIds: string[], preferred?: string): string {
  const taken = new Set(existingTermIds.map((id) => id.trim()).filter(Boolean));
  const candidate = (preferred || '').trim();
  if (candidate && !taken.has(candidate)) {
    return candidate;
  }
  const base = candidate || `local_term_${Date.now().toString(36)}`;
  if (!taken.has(base)) {
    return base;
  }
  let idx = 2;
  while (taken.has(`${base}_${idx}`)) {
    idx += 1;
  }
  return `${base}_${idx}`;
}

export function createDefaultLocalTerm(
  existingTermIds: string[] = [],
  preset: LocalTimeSlotPresetKey = 'standard10',
  today = new Date(),
  slotTemplate?: { timeSlots: TimeSlot[]; mergeableSections?: string[] }
): TermConfig {
  const meta = inferDefaultLocalTermMeta(today);
  const termId = createLocalTermId(existingTermIds, meta.termId);
  const name = '';
  if (slotTemplate && slotTemplate.timeSlots.length > 0) {
    const clonedSlots = cloneTimeSlots(slotTemplate.timeSlots).map((slot, index) => ({
      ...slot,
      section: index + 1,
      periodGroup: slot.periodGroup || Math.ceil((index + 1) / 2),
    }));
    return {
      termId,
      name,
      startDate: meta.startDate,
      totalWeeks: meta.totalWeeks,
      timeSlots: clonedSlots,
      mergeableSections:
        slotTemplate.mergeableSections && slotTemplate.mergeableSections.length > 0
          ? [...slotTemplate.mergeableSections]
          : buildDefaultMergeableSections(clonedSlots.length),
    };
  }
  const presetData = getPresetTimeSlots(preset);
  return {
    termId,
    name,
    startDate: meta.startDate,
    totalWeeks: meta.totalWeeks,
    timeSlots: presetData.timeSlots,
    mergeableSections: presetData.mergeableSections,
  };
}

export function sanitizeLocalTermConfig(
  raw: Partial<TermConfig> | null | undefined,
  fallbackId?: string
): TermConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const termId =
    typeof raw.termId === 'string' && raw.termId.trim()
      ? raw.termId.trim()
      : (fallbackId || '').trim();
  if (!termId) return null;

  const fallbackMeta = inferDefaultLocalTermMeta();
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : termId;
  const parsedDate = parseLocalDate(raw.startDate);
  const startDate = parsedDate ? formatLocalDate(parsedDate) : fallbackMeta.startDate;
  const rawWeeks = Number(raw.totalWeeks ?? 20);
  const totalWeeks = Number.isFinite(rawWeeks)
    ? Math.max(1, Math.round(rawWeeks))
    : 20;

  const validSlots: TimeSlot[] = [];
  if (Array.isArray(raw.timeSlots)) {
    raw.timeSlots.forEach((slot) => {
      if (!slot || typeof slot !== 'object') return;
      const startMin = parseHHMM(slot.start);
      const endMin = parseHHMM(slot.end);
      if (startMin === null || endMin === null || endMin <= startMin) return;
      const section = validSlots.length + 1;
      const pg = Number(slot.periodGroup);
      validSlots.push({
        section,
        start: minutesToHHMM(startMin),
        end: minutesToHHMM(endMin),
        periodGroup: Number.isFinite(pg) && pg >= 1 ? Math.floor(pg) : Math.ceil(section / 2),
      });
    });
  }

  const timeSlots =
    validSlots.length > 0 ? validSlots : getPresetTimeSlots('standard10').timeSlots;

  const rawMergeable = Array.isArray(raw.mergeableSections)
    ? raw.mergeableSections
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim())
    : [];
  const mergeableSections =
    rawMergeable.length > 0 ? rawMergeable : buildDefaultMergeableSections(timeSlots.length);

  return {
    termId,
    name,
    startDate,
    ...(raw.weekStartDay === 7 ? { weekStartDay: 7 as const } : {}),
    totalWeeks,
    timeSlots,
    mergeableSections,
  };
}

export function buildScheduleResponseFromLocalTerms(
  state: LocalTermsStoredSection
): ScheduleResponse {
  const currentTermId =
    state.currentTermId && state.terms.some((t) => t.termId === state.currentTermId)
      ? state.currentTermId
      : state.terms[0]?.termId || '';
  return {
    currentTermId,
    activeTermId: currentTermId,
    terms: state.terms,
    availableTerms: state.terms.map((t) => ({
      termId: t.termId,
      name: t.name || t.termId,
    })),
    courses: [],
    unscheduledCourses: [],
  };
}
