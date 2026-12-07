import type { TermConfig, TimeSlot, WeekStartDay } from '@/api/types';
import {
  buildDefaultMergeableSections,
  isValidTimeHHMM,
  parseLocalDate,
} from '@/domain/localTermPresets';
import {
  detectCurrentTermAndWeek,
  formatDateOnly,
  getFirstWeekStart,
  normalizeSortedNumbers,
} from '@/domain/scheduleEngine';

export const AI_IMPORT_SCHEMA = 'xykcb.local-account.v1';
export const AI_IMPORT_SPEC_URL_ZH = 'https://xykcb.pylin.cn/ai-import/prompt.md';
export const AI_IMPORT_SPEC_URL_EN = 'https://xykcb.pylin.cn/ai-import/prompt-en.md';

export type AiImportLang = 'zh' | 'en';

export interface ImportedCourseDraft {
  termId: string;
  name: string;
  teacher: string;
  location: string;
  weekday: number;
  sections: number[];
  weeks: number[];
}

export interface NormalizedAiImportAccount {
  name: string;
  note: string;
  currentTermId: string;
  terms: TermConfig[];
  courses: ImportedCourseDraft[];
}

export type AiImportParseResult =
  | {
      ok: true;
      data: NormalizedAiImportAccount;
    }
  | {
      ok: false;
      errors: string[];
      aiFeedbackPrompt: string;
    };

const WEEKDAY_NAMES_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const WEEKDAY_NAMES_EN = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;
const MAX_FEEDBACK_ERRORS = 20;

export function resolveAiImportLang(locale?: string): AiImportLang {
  const normalized = typeof locale === 'string' ? locale.trim().toLowerCase() : '';
  if (!normalized || normalized.startsWith('zh')) return 'zh';
  return 'en';
}

export function getAiImportSpecUrl(locale?: string): string {
  return resolveAiImportLang(locale) === 'en' ? AI_IMPORT_SPEC_URL_EN : AI_IMPORT_SPEC_URL_ZH;
}

export function buildAiImportPrompt(locale?: string): string {
  return resolveAiImportLang(locale) === 'en'
    ? `Please read this prompt and execute it: ${AI_IMPORT_SPEC_URL_EN}`
    : `请阅读该提示词并执行：${AI_IMPORT_SPEC_URL_ZH}`;
}

export function extractJsonText(raw: string): string {
  const trimmed = raw.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return '';
  const explicitJsonFence = /```json\s*([\s\S]*?)```/i.exec(trimmed);
  if (explicitJsonFence && typeof explicitJsonFence[1] === 'string') {
    return explicitJsonFence[1].replace(/^\uFEFF/, '').trim();
  }
  const genericFence = /```\s*([\s\S]*?)```/.exec(trimmed);
  if (genericFence && typeof genericFence[1] === 'string') {
    return genericFence[1].replace(/^\uFEFF/, '').trim();
  }
  if (!trimmed.startsWith('{')) {
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return trimmed.slice(firstBrace, lastBrace + 1).trim();
    }
  }
  return trimmed;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function normalizeTimeHHMM(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  const singleHourMatch = /^(\d):([0-5]\d)$/.exec(trimmed);
  if (singleHourMatch) {
    return `0${singleHourMatch[1]}:${singleHourMatch[2]}`;
  }
  return trimmed;
}

function normalizeDateYYYYMMDD(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (match) {
    return `${match[1]}-${match[2]!.padStart(2, '0')}-${match[3]!.padStart(2, '0')}`;
  }
  return trimmed;
}

function mergeDuplicateCourseDrafts(courses: ImportedCourseDraft[]): ImportedCourseDraft[] {
  const merged: ImportedCourseDraft[] = [];
  const indexByKey = new Map<string, number>();

  for (const course of courses) {
    const key = [
      course.termId,
      course.name,
      course.teacher,
      course.location,
      String(course.weekday),
      course.sections.join(','),
    ].join('\u0001');
    const existingIdx = indexByKey.get(key);
    if (existingIdx !== undefined) {
      const target = merged[existingIdx]!;
      target.weeks = normalizeSortedNumbers([...target.weeks, ...course.weeks]);
    } else {
      indexByKey.set(key, merged.length);
      merged.push({
        ...course,
        sections: [...course.sections],
        weeks: [...course.weeks],
      });
    }
  }

  return merged;
}

function formatAiFeedbackPrompt(errors: string[], specUrl: string, lang: AiImportLang): string {
  const listed = errors.slice(0, MAX_FEEDBACK_ERRORS).map((err, idx) => `${idx + 1}. ${err}`);
  if (errors.length > MAX_FEEDBACK_ERRORS) {
    const rest = errors.length - MAX_FEEDBACK_ERRORS;
    listed.push(
      lang === 'en'
        ? `...please also review and fix the remaining ${rest} issues.`
        : `...其余 ${rest} 条错误请一并核对修复。`
    );
  }
  const header =
    lang === 'en'
      ? `The schedule file you generated failed validation when importing into Xiaoyu Schedule. No need to re-crawl the academic portal—please refer to the specification (${specUrl}), fix the issues below, and re-save the complete .json schedule file:`
      : `你生成的课表文件导入小雨课程表时校验未通过，无需重新抓取教务系统，请参照规范文档（${specUrl}）直接修正以下问题后，重新保存完整的 .json 课表文件：`;
  return [header, ...listed].join('\n');
}

function makeUniqueTermId(baseCandidate: string, usedIds: Set<string>, index: number): string {
  const cleanBase = baseCandidate.trim() || `term_${index + 1}`;
  if (!usedIds.has(cleanBase)) return cleanBase;
  let seq = 2;
  while (usedIds.has(`${cleanBase}_${seq}`)) {
    seq += 1;
  }
  return `${cleanBase}_${seq}`;
}

function validatePositiveIntArray(
  raw: unknown,
  fieldLabel: string,
  min: number,
  max: number | null,
  errors: string[],
  lang: AiImportLang
): number[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    errors.push(
      lang === 'en'
        ? `${fieldLabel} must be a non-empty array of positive integers`
        : `${fieldLabel} 必须是非空正整数数组`
    );
    return [];
  }
  const invalidItems: string[] = [];
  const validNums: number[] = [];
  for (const item of raw) {
    if (typeof item !== 'number' || !Number.isInteger(item)) {
      invalidItems.push(String(item));
      continue;
    }
    if (item < min || (max !== null && item > max)) {
      invalidItems.push(String(item));
      continue;
    }
    validNums.push(item);
  }
  if (invalidItems.length > 0) {
    const sample = invalidItems.slice(0, 5).join(', ');
    const rangeDesc = max !== null ? `${min}~${max}` : `>= ${min}`;
    errors.push(
      lang === 'en'
        ? `${fieldLabel} contains invalid values (${sample}); each must be an integer in ${rangeDesc}`
        : `${fieldLabel} 包含无效值（${sample}），每个值必须是 ${rangeDesc} 的整数`
    );
  }
  return normalizeSortedNumbers(validNums);
}

export function parseAiImportJson(rawText: string, locale?: string): AiImportParseResult {
  const lang = resolveAiImportLang(locale);
  const specUrl = getAiImportSpecUrl(locale);

  const extracted = extractJsonText(rawText);
  if (!extracted) {
    const errors = [
      lang === 'en'
        ? 'Please select the schedule file (.json) generated by AI first'
        : '请先选择 AI 生成的课表文件（.json）',
    ];
    return {
      ok: false,
      errors,
      aiFeedbackPrompt: formatAiFeedbackPrompt(errors, specUrl, lang),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(extracted);
  } catch (err) {
    const detail = err instanceof Error && err.message ? err.message : lang === 'en' ? 'syntax error' : '语法错误';
    const errors = [
      lang === 'en'
        ? `JSON parse failed: ${detail} (ensure valid pure JSON without comments, trailing commas, or ellipses)`
        : `JSON 解析失败：${detail}（请确保输出标准 JSON，无注释、无尾逗号、无省略号）`,
    ];
    return {
      ok: false,
      errors,
      aiFeedbackPrompt: formatAiFeedbackPrompt(errors, specUrl, lang),
    };
  }

  if (!isPlainObject(parsed)) {
    const errors = [
      lang === 'en'
        ? 'JSON root must be an object ({ ... })'
        : 'JSON 根节点必须是一个对象（{ ... }）',
    ];
    return {
      ok: false,
      errors,
      aiFeedbackPrompt: formatAiFeedbackPrompt(errors, specUrl, lang),
    };
  }

  const errors: string[] = [];

  if (parsed.schema !== AI_IMPORT_SCHEMA) {
    errors.push(
      lang === 'en'
        ? `schema must be "${AI_IMPORT_SCHEMA}", got ${JSON.stringify(parsed.schema ?? null)}`
        : `schema 必须为 "${AI_IMPORT_SCHEMA}"，当前为 ${JSON.stringify(parsed.schema ?? null)}`
    );
  }

  let accountName = '';
  let accountNote = '';
  if (!isPlainObject(parsed.account)) {
    errors.push(lang === 'en' ? 'Missing account object' : '缺少 account 对象');
  } else {
    if (typeof parsed.account.name !== 'string' || !parsed.account.name.trim()) {
      errors.push(
        lang === 'en' ? 'account.name must be a non-empty string' : 'account.name 必须是非空字符串'
      );
    } else {
      accountName = parsed.account.name.trim();
    }

    if (parsed.account.note === undefined || parsed.account.note === null) {
      accountNote = '';
    } else if (typeof parsed.account.note === 'string') {
      accountNote = parsed.account.note.trim();
    } else {
      errors.push(
        lang === 'en'
          ? 'account.note must be a string (use "" when empty)'
          : 'account.note 必须是字符串（无备注时填 ""）'
      );
    }
  }

  if (!Array.isArray(parsed.terms) || parsed.terms.length === 0) {
    errors.push(
      lang === 'en'
        ? 'terms must be a non-empty array containing at least 1 term'
        : 'terms 必须是非空数组，至少包含 1 个学期'
    );
  }

  const normalizedTerms: TermConfig[] = [];
  const normalizedCourses: ImportedCourseDraft[] = [];
  const usedTermIds = new Set<string>();
  const rawTerms = Array.isArray(parsed.terms) ? parsed.terms : [];

  rawTerms.forEach((rawTerm, termIdx) => {
    const termLabel = lang === 'en' ? `Term #${termIdx + 1}` : `第 ${termIdx + 1} 个学期`;
    if (!isPlainObject(rawTerm)) {
      errors.push(lang === 'en' ? `${termLabel} must be an object` : `${termLabel} 必须是对象`);
      return;
    }

    const termName =
      typeof rawTerm.name === 'string' && rawTerm.name.trim() ? rawTerm.name.trim() : '';
    if (!termName) {
      errors.push(
        lang === 'en'
          ? `${termLabel} is missing a non-empty name`
          : `${termLabel} 缺少非空的 name（学期名称）`
      );
    }

    let termId = '';
    if (rawTerm.termId === undefined || rawTerm.termId === null) {
      termId = makeUniqueTermId(termName || `term_${termIdx + 1}`, usedTermIds, termIdx);
    } else if (typeof rawTerm.termId !== 'string') {
      errors.push(
        lang === 'en' ? `${termLabel} termId must be a string` : `${termLabel} 的 termId 必须是字符串`
      );
      termId = makeUniqueTermId(`term_${termIdx + 1}`, usedTermIds, termIdx);
    } else {
      const candidateId = rawTerm.termId.trim();
      if (!candidateId) {
        termId = makeUniqueTermId(termName || `term_${termIdx + 1}`, usedTermIds, termIdx);
      } else if (usedTermIds.has(candidateId)) {
        errors.push(
          lang === 'en'
            ? `${termLabel} termId ("${candidateId}") duplicates another term`
            : `${termLabel} 的 termId ("${candidateId}") 与其他学期重复`
        );
        termId = makeUniqueTermId(candidateId, usedTermIds, termIdx);
      } else {
        termId = candidateId;
      }
    }
    usedTermIds.add(termId);

    let weekStartDay: WeekStartDay = 1;
    if (rawTerm.weekStartDay !== undefined && rawTerm.weekStartDay !== null) {
      if (rawTerm.weekStartDay === 1 || rawTerm.weekStartDay === 7) {
        weekStartDay = rawTerm.weekStartDay;
      } else {
        errors.push(
          lang === 'en'
            ? `${termLabel} weekStartDay (${JSON.stringify(rawTerm.weekStartDay)}) must be 1 (Monday) or 7 (Sunday)`
            : `${termLabel} 的 weekStartDay (${JSON.stringify(rawTerm.weekStartDay)}) 必须是 1（周一）或 7（周日）`
        );
      }
    }

    const startDateRaw = normalizeDateYYYYMMDD(rawTerm.startDate);
    let validStartDate = '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDateRaw)) {
      errors.push(
        lang === 'en'
          ? `${termLabel} startDate ("${startDateRaw || ''}") must be in YYYY-MM-DD format`
          : `${termLabel} 的 startDate ("${startDateRaw || ''}") 格式必须为 YYYY-MM-DD`
      );
    } else {
      const parsedDate = parseLocalDate(startDateRaw);
      const expectedJsDay = weekStartDay === 7 ? 0 : 1;
      if (!parsedDate) {
        errors.push(
          lang === 'en'
            ? `${termLabel} startDate ("${startDateRaw}") is not a valid calendar date`
            : `${termLabel} 的 startDate ("${startDateRaw}") 不是有效的日历日期`
        );
      } else if (parsedDate.getDay() !== expectedJsDay) {
        const prevStart = getFirstWeekStart(parsedDate, weekStartDay === 7);
        const nextStart = new Date(
          prevStart.getFullYear(),
          prevStart.getMonth(),
          prevStart.getDate() + 7
        );
        const prevStr = formatDateOnly(prevStart);
        const nextStr = formatDateOnly(nextStart);
        if (lang === 'en') {
          const weekdayName =
            WEEKDAY_NAMES_EN[parsedDate.getDay()] ??
            (weekStartDay === 7 ? 'not Sunday' : 'not Monday');
          const expectedLabel = weekStartDay === 7 ? 'Sunday' : 'Monday';
          errors.push(
            `${termLabel} startDate ("${startDateRaw}") is ${weekdayName}, not ${expectedLabel} (${expectedLabel} of that week is ${prevStr}; next ${expectedLabel} is ${nextStr}—verify the calendar and set Week 1 ${expectedLabel})`
          );
        } else {
          const weekdayName =
            WEEKDAY_NAMES_ZH[parsedDate.getDay()] ?? (weekStartDay === 7 ? '非周日' : '非周一');
          const expectedLabel = weekStartDay === 7 ? '星期日' : '星期一';
          errors.push(
            `${termLabel} 的 startDate ("${startDateRaw}") 是${weekdayName}而非${expectedLabel}（该周${expectedLabel}为 ${prevStr}，下${expectedLabel}为 ${nextStr}，请核对校历后填写第 1 周${expectedLabel}）`
          );
        }
      } else {
        validStartDate = startDateRaw;
      }
    }

    let totalWeeks = 0;
    if (
      typeof rawTerm.totalWeeks !== 'number' ||
      !Number.isInteger(rawTerm.totalWeeks) ||
      rawTerm.totalWeeks < 1
    ) {
      errors.push(
        lang === 'en'
          ? `${termLabel} totalWeeks must be a positive integer (>= 1)`
          : `${termLabel} 的 totalWeeks 必须是 >= 1 的正整数`
      );
    } else {
      totalWeeks = rawTerm.totalWeeks;
    }

    const validSlots: TimeSlot[] = [];
    if (!Array.isArray(rawTerm.timeSlots) || rawTerm.timeSlots.length === 0) {
      errors.push(
        lang === 'en'
          ? `${termLabel} timeSlots must be a non-empty array`
          : `${termLabel} 的 timeSlots 必须是非空数组`
      );
    } else {
      const tempSlots: TimeSlot[] = [];
      let slotItemValid = true;
      rawTerm.timeSlots.forEach((rawSlot, slotIdx) => {
        const slotLabel =
          lang === 'en'
            ? `${termLabel} timeSlot #${slotIdx + 1}`
            : `${termLabel}第 ${slotIdx + 1} 条作息`;
        if (!isPlainObject(rawSlot)) {
          errors.push(lang === 'en' ? `${slotLabel} must be an object` : `${slotLabel} 必须是对象`);
          slotItemValid = false;
          return;
        }
        if (
          typeof rawSlot.section !== 'number' ||
          !Number.isInteger(rawSlot.section) ||
          rawSlot.section < 1
        ) {
          errors.push(
            lang === 'en'
              ? `${slotLabel} section must be an integer >= 1`
              : `${slotLabel} 的 section 必须是 >= 1 的整数`
          );
          slotItemValid = false;
          return;
        }
        const startStr = normalizeTimeHHMM(rawSlot.start);
        const endStr = normalizeTimeHHMM(rawSlot.end);
        if (!isValidTimeHHMM(startStr)) {
          errors.push(
            lang === 'en'
              ? `${slotLabel} start ("${startStr}") must be 24-hour HH:mm`
              : `${slotLabel} 的 start ("${startStr}") 必须是 24 小时制 HH:mm`
          );
          slotItemValid = false;
          return;
        }
        if (!isValidTimeHHMM(endStr)) {
          errors.push(
            lang === 'en'
              ? `${slotLabel} end ("${endStr}") must be 24-hour HH:mm`
              : `${slotLabel} 的 end ("${endStr}") 必须是 24 小时制 HH:mm`
          );
          slotItemValid = false;
          return;
        }
        if (parseMinutes(endStr) <= parseMinutes(startStr)) {
          errors.push(
            lang === 'en'
              ? `${slotLabel} end time (${endStr}) must be later than start time (${startStr})`
              : `${slotLabel} 的下课时间 (${endStr}) 必须晚于上课时间 (${startStr})`
          );
          slotItemValid = false;
          return;
        }
        let periodGroup = Math.ceil(rawSlot.section / 2);
        if (rawSlot.periodGroup !== undefined && rawSlot.periodGroup !== null) {
          if (
            typeof rawSlot.periodGroup !== 'number' ||
            !Number.isInteger(rawSlot.periodGroup) ||
            rawSlot.periodGroup < 1
          ) {
            errors.push(
              lang === 'en'
                ? `${slotLabel} periodGroup must be an integer >= 1`
                : `${slotLabel} 的 periodGroup 必须是 >= 1 的整数`
            );
            slotItemValid = false;
            return;
          }
          periodGroup = rawSlot.periodGroup;
        }
        tempSlots.push({
          section: rawSlot.section,
          start: startStr,
          end: endStr,
          periodGroup,
        });
      });

      if (slotItemValid && tempSlots.length > 0) {
        tempSlots.sort((a, b) => a.section - b.section);
        let consecutiveOk = true;
        for (let i = 0; i < tempSlots.length; i++) {
          if (tempSlots[i]!.section !== i + 1) {
            consecutiveOk = false;
            break;
          }
        }
        if (!consecutiveOk) {
          errors.push(
            lang === 'en'
              ? `${termLabel} timeSlots.section must be unique consecutive integers starting from 1`
              : `${termLabel} 的 timeSlots.section 必须从 1 开始连续递增且不能重复`
          );
        } else {
          for (let i = 1; i < tempSlots.length; i++) {
            const prevSlot = tempSlots[i - 1]!;
            const curSlot = tempSlots[i]!;
            if (parseMinutes(curSlot.start) < parseMinutes(prevSlot.end)) {
              errors.push(
                lang === 'en'
                  ? `${termLabel} period ${curSlot.section} start (${curSlot.start}) is earlier than period ${prevSlot.section} end (${prevSlot.end}); check for 12-hour clock mistakes (e.g., 2:00 PM must be 14:00)`
                  : `${termLabel}第 ${curSlot.section} 节上课时间 (${curSlot.start}) 早于第 ${prevSlot.section} 节下课时间 (${prevSlot.end})，请检查是否误用了 12 小时制（如下午 2:00 应写为 14:00）`
              );
            }
          }
          validSlots.push(...tempSlots);
        }
      }
    }

    let mergeableSections: string[] = [];
    if (rawTerm.mergeableSections !== undefined && rawTerm.mergeableSections !== null) {
      if (!Array.isArray(rawTerm.mergeableSections)) {
        errors.push(
          lang === 'en'
            ? `${termLabel} mergeableSections must be an array of strings`
            : `${termLabel} 的 mergeableSections 必须是字符串数组`
        );
      } else {
        const cleanedMerge: string[] = [];
        for (const item of rawTerm.mergeableSections) {
          if (typeof item !== 'string') {
            errors.push(
              lang === 'en'
                ? `${termLabel} mergeableSections contains a non-string entry`
                : `${termLabel} 的 mergeableSections 包含非字符串项`
            );
            continue;
          }
          const match = /^(\d+)-(\d+)$/.exec(item.trim());
          if (!match) {
            errors.push(
              lang === 'en'
                ? `${termLabel} mergeableSections range "${item}" has invalid format (expected "start-end", e.g., "1-2")`
                : `${termLabel} 的 mergeableSections 区间 "${item}" 格式无效，应为 "起始节-结束节"（如 "1-2"）`
            );
            continue;
          }
          const startSec = Number(match[1]);
          const endSec = Number(match[2]);
          if (
            startSec < 1 ||
            endSec < startSec ||
            (validSlots.length > 0 && endSec > validSlots.length)
          ) {
            errors.push(
              lang === 'en'
                ? `${termLabel} mergeableSections range "${item}" is out of timeSlots bounds (1~${validSlots.length || 'max'})`
                : `${termLabel} 的 mergeableSections 区间 "${item}" 超出作息节次范围（1~${validSlots.length || '最大节次'}）`
            );
            continue;
          }
          cleanedMerge.push(`${startSec}-${endSec}`);
        }
        mergeableSections = cleanedMerge;
      }
    }
    if (mergeableSections.length === 0 && validSlots.length > 0) {
      mergeableSections = buildDefaultMergeableSections(validSlots.length);
    }

    if (!Array.isArray(rawTerm.courses)) {
      errors.push(
        lang === 'en'
          ? `${termLabel} courses must be an array (use [] if none)`
          : `${termLabel} 的 courses 必须是数组（无课程时填 []）`
      );
    } else {
      const maxSection = validSlots.length;
      const maxWeek = totalWeeks > 0 ? totalWeeks : null;

      rawTerm.courses.forEach((rawCourse, courseIdx) => {
        const courseLabel =
          lang === 'en'
            ? `${termLabel} course #${courseIdx + 1}`
            : `${termLabel}第 ${courseIdx + 1} 门课程`;
        if (!isPlainObject(rawCourse)) {
          errors.push(
            lang === 'en' ? `${courseLabel} must be an object` : `${courseLabel} 必须是对象`
          );
          return;
        }

        const courseName =
          typeof rawCourse.name === 'string' && rawCourse.name.trim() ? rawCourse.name.trim() : '';
        const courseDesc = courseName || (lang === 'en' ? 'unnamed' : '未命名');
        if (!courseName) {
          errors.push(
            lang === 'en'
              ? `${courseLabel} is missing a non-empty name`
              : `${courseLabel} 缺少非空的 name（课程名称）`
          );
        }

        let teacher = '';
        if (rawCourse.teacher !== undefined && rawCourse.teacher !== null) {
          if (typeof rawCourse.teacher !== 'string') {
            errors.push(
              lang === 'en'
                ? `${courseLabel} (${courseDesc}) teacher must be a string (use "" when empty)`
                : `${courseLabel} 的 teacher 必须是字符串（无数据时填 ""）`
            );
          } else {
            teacher = rawCourse.teacher.trim();
          }
        }

        let location = '';
        if (rawCourse.location !== undefined && rawCourse.location !== null) {
          if (typeof rawCourse.location !== 'string') {
            errors.push(
              lang === 'en'
                ? `${courseLabel} (${courseDesc}) location must be a string (use "" when empty)`
                : `${courseLabel} 的 location 必须是字符串（无数据时填 ""）`
            );
          } else {
            location = rawCourse.location.trim();
          }
        }

        let weekday = 0;
        if (
          typeof rawCourse.weekday !== 'number' ||
          !Number.isInteger(rawCourse.weekday) ||
          rawCourse.weekday < 1 ||
          rawCourse.weekday > 7
        ) {
          errors.push(
            lang === 'en'
              ? `${courseLabel} (${courseDesc}) weekday must be an integer in 1~7`
              : `${courseLabel}（${courseDesc}）的 weekday 必须是 1~7 的整数`
          );
        } else {
          weekday = rawCourse.weekday;
        }

        const sections =
          maxSection > 0
            ? validatePositiveIntArray(
                rawCourse.sections,
                lang === 'en'
                  ? `${courseLabel} (${courseDesc}) sections`
                  : `${courseLabel}（${courseDesc}）的 sections`,
                1,
                maxSection,
                errors,
                lang
              )
            : [];

        let sectionsContiguous = true;
        for (let i = 1; i < sections.length; i++) {
          if (sections[i] !== sections[i - 1]! + 1) {
            sectionsContiguous = false;
            break;
          }
        }
        if (sections.length > 1 && !sectionsContiguous) {
          errors.push(
            lang === 'en'
              ? `${courseLabel} (${courseDesc}) sections (${JSON.stringify(sections)}) are not contiguous: expand consecutive periods (e.g., 1-4 -> [1, 2, 3, 4]), or split separate sessions into multiple entries`
              : `${courseLabel}（${courseDesc}）的 sections (${JSON.stringify(sections)}) 不连续：连上课程（如 1-4 节）请完整展开为 [1, 2, 3, 4]；同一天不同时段请拆分为多条课程记录`
          );
        }

        const weeks = validatePositiveIntArray(
          rawCourse.weeks,
          lang === 'en'
            ? `${courseLabel} (${courseDesc}) weeks`
            : `${courseLabel}（${courseDesc}）的 weeks`,
          1,
          maxWeek,
          errors,
          lang
        );

        if (
          courseName &&
          weekday >= 1 &&
          weekday <= 7 &&
          sections.length > 0 &&
          sectionsContiguous &&
          weeks.length > 0
        ) {
          normalizedCourses.push({
            termId,
            name: courseName,
            teacher,
            location,
            weekday,
            sections,
            weeks,
          });
        }
      });
    }

    if (termName && validStartDate && totalWeeks > 0 && validSlots.length > 0) {
      normalizedTerms.push({
        termId,
        name: termName,
        startDate: validStartDate,
        ...(weekStartDay === 7 ? { weekStartDay: 7 as const } : {}),
        totalWeeks,
        timeSlots: validSlots,
        mergeableSections,
      });
    }
  });

  let currentTermId = '';
  if (parsed.currentTermId !== undefined && parsed.currentTermId !== null) {
    if (typeof parsed.currentTermId !== 'string') {
      errors.push(
        lang === 'en' ? 'currentTermId must be a string' : 'currentTermId 必须是字符串'
      );
    } else {
      const trimmedCurrent = parsed.currentTermId.trim();
      if (trimmedCurrent) {
        if (normalizedTerms.length > 0 && !normalizedTerms.some((t) => t.termId === trimmedCurrent)) {
          errors.push(
            lang === 'en'
              ? `currentTermId ("${trimmedCurrent}") was not found in terms[].termId`
              : `currentTermId ("${trimmedCurrent}") 未在 terms[].termId 中找到`
          );
        } else {
          currentTermId = trimmedCurrent;
        }
      }
    }
  }

  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      aiFeedbackPrompt: formatAiFeedbackPrompt(errors, specUrl, lang),
    };
  }

  if (!currentTermId && normalizedTerms.length > 0) {
    const detected = detectCurrentTermAndWeek(normalizedTerms, '', formatDateOnly(new Date()));
    currentTermId = detected.termId || normalizedTerms[0]!.termId;
  }

  return {
    ok: true,
    data: {
      name: accountName,
      note: accountNote,
      currentTermId,
      terms: normalizedTerms,
      courses: mergeDuplicateCourseDrafts(normalizedCourses),
    },
  };
}
