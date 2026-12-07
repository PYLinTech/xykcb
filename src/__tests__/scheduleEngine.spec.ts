import { describe, expect, it } from 'vitest';
import type { CourseItem, TermConfig } from '@/api/types';
import {
  buildLargeSectionInfo,
  computeContiguousSpans,
  computeTermWeekDelta,
  detectCurrentTermAndWeek,
  formatDateOnly,
  formatNumberRanges,
  getFirstWeekMonday,
  getFirstWeekStart,
  getTermWeekInfo,
  getVisibleWeekdays,
  getWeekDates,
  groupSemesterCourses,
  mergeCoupleDisplayCourses,
  mergeCoursesForTerm,
  placeWeekGridBlocks,
  type CustomCourseItem,
  type DisplayCourse,
} from '@/domain/scheduleEngine';

const sampleTerm: TermConfig = {
  termId: '2025-2026-2',
  startDate: '2026-03-02', // Monday
  totalWeeks: 20,
  mergeableSections: ['1-2', '3-4', '5-6'],
  timeSlots: [
    { section: 1, start: '08:00', end: '08:45', periodGroup: 1 },
    { section: 2, start: '08:55', end: '09:40', periodGroup: 1 },
    { section: 3, start: '10:00', end: '10:45', periodGroup: 2 },
    { section: 4, start: '10:55', end: '11:40', periodGroup: 2 },
    { section: 5, start: '14:00', end: '14:45', periodGroup: 3 },
    { section: 6, start: '14:55', end: '15:40', periodGroup: 3 },
  ],
};

describe('scheduleEngine', () => {
  it('computes Monday of week 1 even when startDate is mid-week or Sunday', () => {
    const wed = new Date(2026, 2, 4); // Wed Mar 4 2026
    expect(formatDateOnly(getFirstWeekMonday(wed))).toBe('2026-03-02');

    const sun = new Date(2026, 2, 8); // Sun Mar 8 2026
    expect(formatDateOnly(getFirstWeekMonday(sun))).toBe('2026-03-02');
  });

  it('computes term week info and week dates accurately', () => {
    expect(getTermWeekInfo(sampleTerm, '2026-03-02')).toEqual({
      week: 1,
      dayOfWeek: 1,
      outOfRange: false,
    });
    expect(getTermWeekInfo(sampleTerm, '2026-03-15')).toEqual({
      week: 2,
      dayOfWeek: 7,
      outOfRange: false,
    });
    expect(getTermWeekInfo(sampleTerm, '2026-02-20')?.outOfRange).toBe(true);

    const w2Dates = getWeekDates(sampleTerm, 2);
    expect(w2Dates?.[1].dateStr).toBe('2026-03-09');
    expect(w2Dates?.[7].dateStr).toBe('2026-03-15');
  });

  it('merges remote courses with overrides and added custom courses', () => {
    const remote: CourseItem[] = [
      {
        id: 'hash_os',
        termId: '2025-2026-2',
        name: '操作系统原理',
        teacher: '张老师',
        location: '计A302',
        weekday: 1,
        sections: [1, 2],
        weeks: [1, 2, 3],
      },
      {
        id: 'hash_db',
        termId: '2025-2026-2',
        name: '数据库系统',
        teacher: '王老师',
        location: '数理B204',
        weekday: 3,
        sections: [5, 6],
        weeks: [1, 2],
      },
    ];

    const custom: CustomCourseItem[] = [
      {
        id: 'ovr_1',
        type: 'override',
        targetHash: 'hash_os',
        termId: '2025-2026-2',
        name: '操作系统原理（实验）',
        location: '实训楼301',
        teacher: '张老师',
        weekday: 1,
        sections: [1, 2],
        weeks: [1, 2, 3, 4],
        updatedAt: 1,
      },
      {
        id: 'add_1',
        type: 'add',
        targetHash: '',
        termId: '2025-2026-2',
        name: '竞赛集训',
        location: '创新实验室',
        teacher: '陈老师',
        weekday: 2,
        sections: [3, 4],
        weeks: [1, 3, 5],
        updatedAt: 2,
      },
    ];

    const merged = mergeCoursesForTerm(remote, custom, '2025-2026-2');
    expect(merged).toHaveLength(3);
    expect(merged[0].name).toBe('操作系统原理（实验）');
    expect(merged[0].customType).toBe('override');
    expect(merged[1].name).toBe('竞赛集训');
    expect(merged[1].customType).toBe('add');
    expect(merged[2].id).toBe('hash_db');
  });

  it('builds large sections and contiguous spans correctly', () => {
    const info = buildLargeSectionInfo(sampleTerm.mergeableSections, sampleTerm.timeSlots);
    expect(info.groups).toHaveLength(3);
    expect(info.groups[0].startTime).toBe('08:00');
    expect(info.groups[0].endTime).toBe('09:40');
    expect(info.sectionToGroupIndex.get(4)).toBe(1);

    expect(formatNumberRanges([1, 2, 3, 5, 7, 8])).toBe('1-3,5,7-8');
    expect(computeContiguousSpans([1, 2, 5, 6])).toEqual([
      { start: 1, span: 2 },
      { start: 5, span: 2 },
    ]);
  });

  it('detects fallback term cleanly', () => {
    const detected = detectCurrentTermAndWeek([
      {
        ...sampleTerm,
        termId: '2024-2025-2',
        startDate: '2025-02-24',
      },
      sampleTerm,
    ]);
    expect(detected.termId).toBe('2025-2026-2');
    expect(detected.week).toBeGreaterThanOrEqual(1);
  });

  it('stacks same-slot overlapping courses by start time and start week', () => {
    const largeSectionInfo = buildLargeSectionInfo(sampleTerm.mergeableSections, sampleTerm.timeSlots);
    const lateStartTime: DisplayCourse = {
      id: 'c_late',
      termId: '2025-2026-2',
      name: '晚开始课程',
      teacher: '李老师',
      location: '东区操场',
      weekday: 5,
      sections: [5, 6],
      weeks: [1, 2],
      startTime: '14:20',
      tone: 'blue',
    };
    const earlyStartTime: DisplayCourse = {
      id: 'c_early',
      termId: '2025-2026-2',
      name: '早开始课程',
      teacher: '孙老师',
      location: '东区体育馆',
      weekday: 5,
      sections: [5, 6],
      weeks: [3, 4],
      startTime: '14:00',
      tone: 'cyan',
    };

    const byClock = placeWeekGridBlocks({
      courses: [lateStartTime, earlyStartTime],
      visibleDayCount: 7,
      useLargeSection: false,
      largeSectionInfo,
      timeSlots: sampleTerm.timeSlots,
    });
    expect(byClock).toHaveLength(1);
    expect(byClock[0].rowStart).toBe(5);
    expect(byClock[0].rowSpan).toBe(2);
    expect(byClock[0].course.id).toBe('c_early');
    expect(byClock[0].overlapCount).toBe(2);
    expect(byClock[0].courses.map((c) => c.id)).toEqual(['c_early', 'c_late']);

    const sameClockLaterWeek: DisplayCourse = {
      ...lateStartTime,
      id: 'w_later',
      startTime: undefined,
      weeks: [3, 4],
    };
    const sameClockEarlierWeek: DisplayCourse = {
      ...earlyStartTime,
      id: 'w_earlier',
      startTime: undefined,
      weeks: [1, 2],
    };

    const byWeek = placeWeekGridBlocks({
      courses: [sameClockLaterWeek, sameClockEarlierWeek],
      visibleDayCount: 7,
      useLargeSection: false,
      largeSectionInfo,
      timeSlots: sampleTerm.timeSlots,
    });
    expect(byWeek).toHaveLength(1);
    expect(byWeek[0].course.id).toBe('w_earlier');
    expect(byWeek[0].courses.map((c) => c.id)).toEqual(['w_earlier', 'w_later']);
  });

  it('displays the earlier-starting course on partial slot overlap', () => {
    const largeSectionInfo = buildLargeSectionInfo(sampleTerm.mergeableSections, sampleTerm.timeSlots);
    const laterPartial: DisplayCourse = {
      id: 'partial_67',
      termId: '2025-2026-2',
      name: '第6-7节课程',
      teacher: '周老师',
      location: 'B201',
      weekday: 2,
      sections: [6, 7],
      weeks: [1, 2],
      tone: 'violet',
    };
    const earlierPartial: DisplayCourse = {
      id: 'partial_56',
      termId: '2025-2026-2',
      name: '第5-6节课程',
      teacher: '赵老师',
      location: 'A101',
      weekday: 2,
      sections: [5, 6],
      weeks: [1, 2],
      tone: 'emerald',
    };

    const blocks = placeWeekGridBlocks({
      courses: [laterPartial, earlierPartial],
      visibleDayCount: 7,
      useLargeSection: false,
      largeSectionInfo,
      timeSlots: sampleTerm.timeSlots,
    });
    expect(blocks).toHaveLength(1);
    expect(blocks[0].course.id).toBe('partial_56');
    expect(blocks[0].rowStart).toBe(5);
    expect(blocks[0].rowSpan).toBe(2);
    expect(blocks[0].overlapCount).toBe(2);
    expect(blocks[0].courses.map((c) => c.id)).toEqual(['partial_56', 'partial_67']);
  });

  it('orders large-section overlaps by actual start section time', () => {
    const largeSectionInfo = buildLargeSectionInfo(sampleTerm.mergeableSections, sampleTerm.timeSlots);
    const sec2Only: DisplayCourse = {
      id: 'sec_2',
      termId: '2025-2026-2',
      name: '第二节单节',
      teacher: '陈老师',
      location: 'C102',
      weekday: 1,
      sections: [2],
      weeks: [1],
      tone: 'amber',
    };
    const sec12: DisplayCourse = {
      id: 'sec_12',
      termId: '2025-2026-2',
      name: '一二节连堂',
      teacher: '张老师',
      location: 'A302',
      weekday: 1,
      sections: [1, 2],
      weeks: [2],
      tone: 'blue',
    };

    const blocks = placeWeekGridBlocks({
      courses: [sec2Only, sec12],
      visibleDayCount: 7,
      useLargeSection: true,
      largeSectionInfo,
      timeSlots: sampleTerm.timeSlots,
    });
    expect(blocks).toHaveLength(1);
    expect(blocks[0].rowStart).toBe(1);
    expect(blocks[0].rowSpan).toBe(1);
    expect(blocks[0].course.id).toBe('sec_12');
    expect(blocks[0].overlapCount).toBe(2);
    expect(blocks[0].courses.map((c) => c.id)).toEqual(['sec_12', 'sec_2']);
  });

  it('renders bridging overlaps across non-overlapping blocks without dropping courses', () => {
    const largeSectionInfo = buildLargeSectionInfo(sampleTerm.mergeableSections, sampleTerm.timeSlots);
    const courseA: DisplayCourse = {
      id: 'A',
      termId: '2025-2026-2',
      name: '课程A',
      teacher: '甲',
      location: '101',
      weekday: 4,
      sections: [1, 2],
      weeks: [1, 2],
      tone: 'emerald',
    };
    const courseB: DisplayCourse = {
      id: 'B',
      termId: '2025-2026-2',
      name: '课程B',
      teacher: '乙',
      location: '102',
      weekday: 4,
      sections: [1, 2, 3, 4],
      weeks: [3, 4],
      tone: 'rose',
    };
    const courseC: DisplayCourse = {
      id: 'C',
      termId: '2025-2026-2',
      name: '课程C',
      teacher: '丙',
      location: '103',
      weekday: 4,
      sections: [3, 4],
      weeks: [1, 2],
      tone: 'cyan',
    };

    const blocks = placeWeekGridBlocks({
      courses: [courseC, courseB, courseA],
      visibleDayCount: 7,
      useLargeSection: false,
      largeSectionInfo,
      timeSlots: sampleTerm.timeSlots,
    });
    expect(blocks).toHaveLength(2);
    expect(blocks[0].course.id).toBe('A');
    expect(blocks[0].rowStart).toBe(1);
    expect(blocks[0].rowSpan).toBe(2);
    expect(blocks[0].overlapCount).toBe(2);
    expect(blocks[0].courses.map((c) => c.id)).toEqual(['A', 'B']);

    expect(blocks[1].course.id).toBe('C');
    expect(blocks[1].rowStart).toBe(3);
    expect(blocks[1].rowSpan).toBe(2);
    expect(blocks[1].overlapCount).toBe(2);
    expect(blocks[1].courses.map((c) => c.id)).toEqual(['B', 'C']);
  });

  it('keeps calendar-day calculations accurate across month, leap-year, and DST boundaries', () => {
    // Leap-year February -> March boundary with mid-week start date (2024-02-28 Wed -> Mon 2024-02-26)
    const leapTerm: TermConfig = {
      ...sampleTerm,
      termId: '2023-2024-2',
      startDate: '2024-02-28',
      totalWeeks: 20,
    };
    expect(formatDateOnly(getFirstWeekMonday(new Date(2024, 1, 28)))).toBe('2024-02-26');
    expect(getTermWeekInfo(leapTerm, '2024-02-29')).toEqual({
      week: 1,
      dayOfWeek: 4,
      outOfRange: false,
    });
    expect(getTermWeekInfo(leapTerm, '2024-03-11')).toEqual({
      week: 3,
      dayOfWeek: 1,
      outOfRange: false,
    });
    expect(getWeekDates(leapTerm, 1)?.[4].dateStr).toBe('2024-02-29');
    expect(getWeekDates(leapTerm, 3)?.[7].dateStr).toBe('2024-03-17');

    // Autumn term spanning October -> November (covering US/EU fall DST transition months)
    const autumnTerm: TermConfig = {
      ...sampleTerm,
      termId: '2026-2027-1',
      startDate: '2026-09-07',
      totalWeeks: 20,
    };
    const w9 = getWeekDates(autumnTerm, 9); // 2026-11-02..2026-11-08
    expect(w9?.[1].dateStr).toBe('2026-11-02');
    expect(w9?.[7].dateStr).toBe('2026-11-08');
    expect(getTermWeekInfo(autumnTerm, '2026-11-02')).toEqual({
      week: 9,
      dayOfWeek: 1,
      outOfRange: false,
    });
  });

  it('clears startTime and endTime when override changes sections, and preserves them when unchanged', () => {
    const remote: CourseItem[] = [
      {
        id: 'hash_sec_changed',
        termId: '2025-2026-2',
        name: '线性代数',
        teacher: '李老师',
        location: 'A101',
        weekday: 2,
        sections: [1, 2],
        weeks: [1, 2],
        startTime: '08:00',
        endTime: '09:40',
      },
      {
        id: 'hash_sec_kept',
        termId: '2025-2026-2',
        name: '大学物理',
        teacher: '周老师',
        location: 'B202',
        weekday: 4,
        sections: [3, 4],
        weeks: [1, 2],
        startTime: '10:00',
        endTime: '11:40',
      },
    ];

    const custom: CustomCourseItem[] = [
      {
        id: 'ovr_changed',
        type: 'override',
        targetHash: 'hash_sec_changed',
        termId: '2025-2026-2',
        name: '线性代数',
        location: 'A101',
        teacher: '李老师',
        weekday: 2,
        sections: [3, 4],
        weeks: [1, 2],
        updatedAt: 1,
      },
      {
        id: 'ovr_kept',
        type: 'override',
        targetHash: 'hash_sec_kept',
        termId: '2025-2026-2',
        name: '大学物理（重修）',
        location: 'C303',
        teacher: '周老师',
        weekday: 4,
        sections: [4, 3], // same set, unsorted
        weeks: [1, 2],
        updatedAt: 2,
      },
    ];

    const merged = mergeCoursesForTerm(remote, custom, '2025-2026-2');
    const changed = merged.find((c) => c.id === 'hash_sec_changed');
    const kept = merged.find((c) => c.id === 'hash_sec_kept');

    expect(changed?.sections).toEqual([3, 4]);
    expect(changed?.startTime).toBeUndefined();
    expect(changed?.endTime).toBeUndefined();

    expect(kept?.name).toBe('大学物理（重修）');
    expect(kept?.startTime).toBe('10:00');
    expect(kept?.endTime).toBe('11:40');
  });

  it('groups multi-slot semester courses while preserving sorted sessions and teacher deduplication', () => {
    const aiSlots: DisplayCourse[] = [
      {
        id: 'ai_fri_late',
        termId: '2025-2026-2',
        courseCode: 'CS301',
        name: '人工智能',
        teacher: '解军',
        location: '2310-2',
        weekday: 5,
        sections: [1, 2],
        weeks: [11, 12, 13, 14, 15, 16],
        tone: 'emerald',
      },
      {
        id: 'ai_wed',
        termId: '2025-2026-2',
        courseCode: 'CS301',
        name: '人工智能',
        teacher: '解军',
        location: '2609',
        weekday: 3,
        sections: [3, 4],
        weeks: [2, 3, 4, 5, 6, 7, 8, 9, 10],
        tone: 'emerald',
      },
      {
        id: 'ai_fri_early',
        termId: '2025-2026-2',
        courseCode: 'CS301',
        name: '人工智能',
        teacher: '解军',
        location: '2602',
        weekday: 5,
        sections: [1, 2],
        weeks: [2, 3, 4, 5, 6, 7, 8, 9, 10],
        tone: 'emerald',
      },
    ];

    const groups = groupSemesterCourses(aiSlots);
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe('人工智能');
    expect(groups[0].courseCode).toBe('CS301');
    expect(groups[0].hasUniformTeacher).toBe(true);
    expect(groups[0].teachers).toEqual(['解军']);
    expect(groups[0].courses.map((c) => c.id)).toEqual([
      'ai_wed',
      'ai_fri_early',
      'ai_fri_late',
    ]);
  });

  it('merges same courseCode + name with different teachers and marks hasUniformTeacher false', () => {
    const labCourses: DisplayCourse[] = [
      {
        id: 'lab_1',
        termId: '2025-2026-2',
        courseCode: 'LAB101',
        name: '综合实验',
        teacher: '张老师',
        location: 'A101',
        weekday: 1,
        sections: [1, 2],
        weeks: [1, 2],
        tone: 'blue',
      },
      {
        id: 'lab_2',
        termId: '2025-2026-2',
        courseCode: 'LAB101',
        name: '综合实验',
        teacher: '李老师',
        location: 'A102',
        weekday: 4,
        sections: [3, 4],
        weeks: [3, 4],
        tone: 'blue',
      },
    ];

    const groups = groupSemesterCourses(labCourses);
    expect(groups).toHaveLength(1);
    expect(groups[0].hasUniformTeacher).toBe(false);
    expect(groups[0].teachers).toEqual(['张老师', '李老师']);
  });

  it('groups courses without courseCode by name + teacher and separates couple-space owners', () => {
    const mixed: DisplayCourse[] = [
      {
        id: 'nocode_1',
        termId: '2025-2026-2',
        name: '体育',
        teacher: '王老师',
        location: '操场',
        weekday: 2,
        sections: [3, 4],
        weeks: [1, 2],
        tone: 'amber',
      },
      {
        id: 'nocode_2',
        termId: '2025-2026-2',
        name: '体育',
        teacher: '王老师',
        location: '体育馆',
        weekday: 4,
        sections: [5, 6],
        weeks: [3, 4],
        tone: 'amber',
      },
      {
        id: 'primary_shared',
        termId: '2025-2026-2',
        courseCode: 'PE200',
        name: '大学英语',
        teacher: '陈老师',
        location: '教101',
        weekday: 1,
        sections: [1, 2],
        weeks: [1, 2],
        tone: 'cyan',
        ownerRole: 'primary',
        ownerAccountId: 'hnit:p1',
      },
      {
        id: 'primary_shared_2',
        termId: '2025-2026-2',
        courseCode: 'PE200',
        name: '大学英语',
        teacher: '陈老师',
        location: '教102',
        weekday: 3,
        sections: [1, 2],
        weeks: [1, 2],
        tone: 'cyan',
        ownerRole: 'primary',
        ownerAccountId: 'hnit:p1',
        isSharedWithPartner: true,
      },
      {
        id: 'couple:hnit:p2:sec_1',
        termId: '2025-2026-2',
        courseCode: 'PE200',
        name: '大学英语',
        teacher: '陈老师',
        location: '教101',
        weekday: 1,
        sections: [1, 2],
        weeks: [1, 2],
        tone: 'couple',
        ownerRole: 'secondary',
        ownerAccountId: 'hnit:p2',
      },
    ];

    const groups = groupSemesterCourses(mixed);
    expect(groups).toHaveLength(3);
    expect(groups[0].name).toBe('体育');
    expect(groups[0].courses).toHaveLength(2);

    expect(groups[1].name).toBe('大学英语');
    expect(groups[1].ownerRole).toBe('primary');
    expect(groups[1].isSharedWithPartner).toBe(true);
    expect(groups[1].courses).toHaveLength(2);

    expect(groups[2].name).toBe('大学英语');
    expect(groups[2].ownerRole).toBe('secondary');
    expect(groups[2].isSharedWithPartner).toBe(false);
    expect(groups[2].courses).toHaveLength(1);
  });

  it('merges same-course arrangements in placeWeekGridBlocks and counts distinct logical courses for overlapCount', () => {
    const largeSectionInfo = buildLargeSectionInfo(sampleTerm.mergeableSections, sampleTerm.timeSlots);
    const dotnet1: DisplayCourse = {
      id: 'dotnet_1',
      termId: '2025-2026-2',
      courseCode: 'NET100',
      name: '.NET技术',
      teacher: '解军',
      location: '2603',
      weekday: 2,
      sections: [1, 2],
      weeks: [1, 2, 3],
      tone: 'violet',
    };
    const dotnet2: DisplayCourse = {
      id: 'dotnet_2',
      termId: '2025-2026-2',
      courseCode: 'NET100',
      name: '.NET技术',
      teacher: '解军',
      location: '2605',
      weekday: 2,
      sections: [1, 2],
      weeks: [4, 5, 6],
      tone: 'violet',
    };
    const dotnet3: DisplayCourse = {
      id: 'dotnet_3',
      termId: '2025-2026-2',
      courseCode: 'NET100',
      name: '.NET技术',
      teacher: '解军',
      location: '2607',
      weekday: 2,
      sections: [1, 2],
      weeks: [7, 8, 9],
      tone: 'violet',
    };

    const sameCourseBlocks = placeWeekGridBlocks({
      courses: [dotnet3, dotnet1, dotnet2],
      visibleDayCount: 7,
      useLargeSection: true,
      largeSectionInfo,
      timeSlots: sampleTerm.timeSlots,
    });
    expect(sameCourseBlocks).toHaveLength(1);
    expect(sameCourseBlocks[0].overlapCount).toBe(1);
    expect(sameCourseBlocks[0].courseGroups).toHaveLength(1);
    expect(sameCourseBlocks[0].courses).toHaveLength(3);

    const otherCourse: DisplayCourse = {
      id: 'soft_test',
      termId: '2025-2026-2',
      courseCode: 'ST200',
      name: '软件测试',
      teacher: '王老师',
      location: '1101',
      weekday: 2,
      sections: [1, 2],
      weeks: [10, 11],
      tone: 'blue',
    };

    const mixedBlocks = placeWeekGridBlocks({
      courses: [dotnet2, dotnet1, otherCourse],
      visibleDayCount: 7,
      useLargeSection: true,
      largeSectionInfo,
      timeSlots: sampleTerm.timeSlots,
    });
    expect(mixedBlocks).toHaveLength(1);
    expect(mixedBlocks[0].overlapCount).toBe(2);
    expect(mixedBlocks[0].courseGroups).toHaveLength(2);
    expect(mixedBlocks[0].courses).toHaveLength(3);
  });

  it('assigns distinct, non-adjacent, deterministic tones across 8 courses and stays stable on edits or additions', () => {
    const termId = '2025-2026-2';
    const remote: CourseItem[] = [
      { id: 'c1', termId, courseCode: 'C01', name: '习近平新时代中国特色社会主义思想概论', teacher: '邹召松', location: '3208', weekday: 1, sections: [1, 2], weeks: [1, 2] },
      { id: 'c2', termId, courseCode: 'C02', name: '软件测试技术', teacher: '徐艳山', location: '2609', weekday: 1, sections: [3, 4], weeks: [1, 2] },
      { id: 'c3', termId, courseCode: 'C03', name: '数据仓库与挖掘', teacher: '唐诗琪', location: '2604', weekday: 1, sections: [5, 6], weeks: [1, 2] },
      { id: 'c4', termId, courseCode: 'C04', name: '微信小程序设计', teacher: '周海军', location: '2609', weekday: 1, sections: [7, 8], weeks: [1, 2] },
      { id: 'c5', termId, courseCode: 'C05', name: '大学生职业规划与就业指导', teacher: '黄馨仪', location: '3513', weekday: 2, sections: [3, 4], weeks: [1, 2] },
      { id: 'c6', termId, courseCode: 'C06', name: '.NET技术', teacher: '解军', location: '2603', weekday: 3, sections: [1, 2], weeks: [1, 2] },
      { id: 'c7', termId, courseCode: 'C07', name: '软件设计与体系结构', teacher: '周卫红', location: '2603', weekday: 4, sections: [1, 2], weeks: [1, 2] },
      { id: 'c8', termId, courseCode: 'C08', name: '软件项目管理', teacher: '周卫红', location: '2602', weekday: 5, sections: [1, 2], weeks: [1, 2] },
    ];

    const baseline = mergeCoursesForTerm(remote, [], termId);
    const baselineTones = new Map(baseline.map((c) => [c.id, c.tone]));
    // 8 courses fit inside the 10-tone palette -> all 8 receive distinct tones
    expect(new Set(baseline.map((c) => c.tone)).size).toBe(8);

    const closePairs = new Set([
      'amber|orange',
      'emerald|teal',
      'blue|indigo',
      'indigo|violet',
    ]);
    for (const [a, b] of [
      ['c1', 'c2'],
      ['c2', 'c3'],
      ['c3', 'c4'],
      ['c2', 'c5'],
      ['c6', 'c7'],
      ['c7', 'c8'],
    ]) {
      const pairKey = [baselineTones.get(a)!, baselineTones.get(b)!].sort().join('|');
      expect(closePairs.has(pairKey)).toBe(false);
    }

    // Input order independence / determinism
    const shuffled = mergeCoursesForTerm([...remote].reverse(), [], termId);
    for (const c of shuffled) {
      expect(c.tone).toBe(baselineTones.get(c.id));
    }

    // Overriding a remote course (renaming, moving slot/room) keeps ALL remote tones unchanged
    const overrideOnly: CustomCourseItem[] = [
      {
        id: 'ovr_c6',
        type: 'override',
        targetHash: 'c6',
        termId,
        name: '.NET框架精讲',
        location: '2101',
        teacher: '新教师',
        weekday: 4,
        sections: [5, 6],
        weeks: [3, 4],
        updatedAt: 10,
      },
    ];
    const afterOverride = mergeCoursesForTerm(remote, overrideOnly, termId);
    for (const c of afterOverride) {
      expect(c.tone).toBe(baselineTones.get(c.id));
    }

    // Adding a custom course keeps ALL existing remote tones unchanged and avoids adjacent c1 (Mon 1-2)
    const withCustomAdd: CustomCourseItem[] = [
      ...overrideOnly,
      {
        id: 'add_1',
        type: 'add',
        targetHash: '',
        termId,
        name: '科研训练',
        location: '3101',
        teacher: '李老师',
        weekday: 2,
        sections: [1, 2],
        weeks: [1, 2],
        updatedAt: 20,
      },
    ];
    const afterAdd = mergeCoursesForTerm(remote, withCustomAdd, termId);
    for (const c of afterAdd) {
      if (c.customType !== 'add') {
        expect(c.tone).toBe(baselineTones.get(c.id));
      } else {
        // Mon 1-2 (c1), Tue 3-4 (c5), Wed 1-2 (c6) are orthogonal neighbors of Tue 1-2
        expect(c.tone).not.toBe(baselineTones.get('c1'));
        expect(c.tone).not.toBe(baselineTones.get('c5'));
        expect(c.tone).not.toBe(baselineTones.get('c6'));
      }
    }
  });

  it('avoids adjacent tone collisions even when total courses exceed 10', () => {
    const termId = '2025-2026-2';
    const dense: CourseItem[] = [];
    let seq = 1;
    for (let day = 1; day <= 4; day++) {
      for (let slot = 1; slot <= 3; slot++) {
        const s = (slot - 1) * 2 + 1;
        dense.push({
          id: `dense_${seq}`,
          termId,
          courseCode: `D${String(seq).padStart(2, '0')}`,
          name: `课程${seq}`,
          teacher: '教师',
          location: '101',
          weekday: day,
          sections: [s, s + 1],
          weeks: [1, 2],
        });
        seq++;
      }
    }

    const merged = mergeCoursesForTerm(dense, [], termId);
    const byPos = new Map<string, string>();
    for (const c of merged) {
      byPos.set(`${c.weekday}-${Math.ceil(c.sections[0] / 2)}`, c.tone);
    }

    for (let day = 1; day <= 4; day++) {
      for (let slot = 1; slot <= 3; slot++) {
        const cur = byPos.get(`${day}-${slot}`);
        const right = byPos.get(`${day + 1}-${slot}`);
        const down = byPos.get(`${day}-${slot + 1}`);
        if (right) expect(cur).not.toBe(right);
        if (down) expect(cur).not.toBe(down);
      }
    }
  });

  it('synthesizes 1-section groups in buildLargeSectionInfo for timeSlots outside mergeableSections', () => {
    const info = buildLargeSectionInfo(['1-2', '3-4'], sampleTerm.timeSlots);
    expect(info.groups).toHaveLength(4);
    expect(info.groups.map((g) => g.name)).toEqual(['1-2', '3-4', '5', '6']);
    expect(info.sectionToGroupIndex.get(5)).toBe(2);
    expect(info.sectionToGroupIndex.get(6)).toBe(3);
  });

  it('preserves non-positive shifted weeks in mergeCoupleDisplayCourses instead of conflating with empty or positive weeks', () => {
    const baseCourse: DisplayCourse = {
      id: 'p1',
      rawId: 'p1',
      termId: '2025-2026-2',
      name: '高等数学',
      location: '教A101',
      teacher: '张老师',
      weekday: 1,
      sections: [1, 2],
      weeks: [],
      tone: 'teal',
      ownerAccountId: 'hnit:p1',
      ownerRole: 'primary',
    };
    const partnerCourse: DisplayCourse = {
      id: 'partner:s1',
      rawId: 's1',
      termId: '2025-2026-2',
      name: '高等数学',
      location: '教A101',
      teacher: '张老师',
      weekday: 1,
      sections: [1, 2],
      weeks: [1, 2], // with partnerWeekDelta = 2 -> shifted [-1, 0]
      tone: 'blue',
      ownerAccountId: 'hnit:s1',
      ownerName: 'TA',
      ownerRole: 'secondary',
    };

    const withEmptyWeeks = mergeCoupleDisplayCourses([baseCourse], [partnerCourse], 2);
    expect(withEmptyWeeks.primary).toHaveLength(1);
    expect(withEmptyWeeks.partner).toHaveLength(1);
    expect(withEmptyWeeks.primary[0].isSharedWithPartner).toBeUndefined();

    const withWeekOne = mergeCoupleDisplayCourses(
      [{ ...baseCourse, weeks: [1] }],
      [partnerCourse],
      2
    );
    expect(withWeekOne.primary).toHaveLength(1);
    expect(withWeekOne.partner).toHaveLength(1);
    expect(withWeekOne.primary[0].isSharedWithPartner).toBeUndefined();
  });

  it('supports generalized Sunday-first weeks across date mapping, delta calculation, and grid columns', () => {
    const sundayTerm: TermConfig = {
      ...sampleTerm,
      termId: '2026-2027-1',
      startDate: '2026-09-06', // Sunday
      weekStartDay: 7,
    };
    const mondayTerm: TermConfig = {
      ...sampleTerm,
      termId: '2026-2027-1',
      startDate: '2026-09-07', // Monday of same teaching week
      weekStartDay: 1,
    };

    expect(formatDateOnly(getFirstWeekStart(new Date(2026, 8, 7), true))).toBe('2026-09-06');
    expect(getVisibleWeekdays(true, true)).toEqual([7, 1, 2, 3, 4, 5, 6]);
    expect(getVisibleWeekdays(false, true)).toEqual([1, 2, 3, 4, 5]);

    // Sunday belongs to Week 1 (not previous week) and Week 2 starts on next Sunday
    expect(getTermWeekInfo(sundayTerm, '2026-09-06')).toEqual({
      week: 1,
      dayOfWeek: 7,
      outOfRange: false,
    });
    expect(getTermWeekInfo(sundayTerm, '2026-09-13')).toEqual({
      week: 2,
      dayOfWeek: 7,
      outOfRange: false,
    });

    const week1Dates = getWeekDates(sundayTerm, 1)!;
    expect(week1Dates[7]?.dateStr).toBe('2026-09-06');
    expect(week1Dates[1]?.dateStr).toBe('2026-09-07');
    expect(week1Dates[6]?.dateStr).toBe('2026-09-12');

    // Sunday-first term starting Sep 6 aligns with Monday-first term starting Sep 7 (delta = 0)
    expect(computeTermWeekDelta(sundayTerm, mondayTerm)).toBe(0);
    expect(computeTermWeekDelta(mondayTerm, sundayTerm)).toBe(0);

    // detectCurrentTermAndWeek reads term.weekStartDay even when fallbackSundayFirst is false
    expect(detectCurrentTermAndWeek([sundayTerm], undefined, '2026-09-13')).toEqual({
      termId: '2026-2027-1',
      week: 2,
    });

    const largeSectionInfo = buildLargeSectionInfo(
      sampleTerm.mergeableSections,
      sampleTerm.timeSlots
    );
    const sunCourse: DisplayCourse = {
      id: 'sun_c',
      termId: '2026-2027-1',
      name: '周日实验课',
      teacher: '陈老师',
      location: '实验楼',
      weekday: 7,
      sections: [1, 2],
      weeks: [1, 2],
      tone: 'emerald',
    };
    const monCourse: DisplayCourse = {
      ...sunCourse,
      id: 'mon_c',
      name: '周一数学',
      weekday: 1,
    };

    const fullWeek = placeWeekGridBlocks({
      courses: [sunCourse, monCourse],
      visibleDayCount: 7,
      sundayFirst: true,
      useLargeSection: true,
      largeSectionInfo,
      timeSlots: sampleTerm.timeSlots,
    });
    expect(fullWeek.map((b) => [b.course.id, b.gridColumn])).toEqual([
      ['sun_c', 2], // Sunday in first day column
      ['mon_c', 3], // Monday in second day column
    ]);

    const fiveDay = placeWeekGridBlocks({
      courses: [sunCourse, monCourse],
      visibleDayCount: 5,
      sundayFirst: true,
      useLargeSection: true,
      largeSectionInfo,
      timeSlots: sampleTerm.timeSlots,
    });
    expect(fiveDay.map((b) => [b.course.id, b.gridColumn])).toEqual([
      ['mon_c', 2], // Monday shifts to first day column when weekend is hidden
    ]);
  });
});
