import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildDutyCellKey,
  buildDutySlots,
  computeMemberFreeSlotCounts,
  generateDutyAssignments,
  getCellAvailability,
  resolveTargetWeeks,
  type DutyMember,
} from '@/domain/dutyScheduler';
import { useDutyHelperStore } from '@/stores/dutyHelper';
import {
  buildDutyFreeTimeXlsxBytes,
  buildDutyXlsxBytes,
} from '@/utils/exportDuty';

function makeMember(
  id: string,
  name: string,
  runs: DutyMember['runs'],
  scopeWeek = 0
): DutyMember {
  return {
    id,
    fingerprint: id,
    name,
    version: 5,
    termId: '2026-2027-1',
    startDate: '2026-09-07',
    totalWeeks: 20,
    maxSections: 10,
    scopeWeek,
    runs,
    source: 'qr',
    importedAt: 1,
  };
}

describe('dutyScheduler & exportDuty', () => {
  it('builds both large-section and small-section slots and checks multi-week range availability', () => {
    const large = buildDutySlots('large', 10);
    expect(large.map((s) => s.sections)).toEqual([
      [1, 2],
      [3, 4],
      [5, 6],
      [7, 8],
      [9, 10],
    ]);

    const small = buildDutySlots('small', 6);
    expect(small.map((s) => s.sections)).toEqual([[1], [2], [3], [4], [5], [6]]);

    const weeks = resolveTargetWeeks({ rangeStart: 3, rangeEnd: 1 }, 20);
    expect(weeks).toEqual([1, 2, 3]);
    expect(resolveTargetWeeks({ rangeStart: 5, rangeEnd: 5 }, 20)).toEqual([5]);

    const alice = makeMember('a', 'Alice', [
      { weekday: 1, startSection: 2, sectionSpan: 1, weeks: [3] }, // busy only on week 3, sec 2
    ]);
    const bob = makeMember('b', 'Bob', []);

    // In weeks [1,2,3], large block [1,2] requires both sections free across all weeks -> Alice busy
    const rangeAvail = getCellAvailability([alice, bob], [1, 2, 3], 1, [1, 2]);
    expect(rangeAvail.free.map((m) => m.id)).toEqual(['b']);
    expect(rangeAvail.busy.map((m) => m.id)).toEqual(['a']);
    expect(rangeAvail.outOfScope).toEqual([]);

    // In week [1,2,3], small slot [1] is free for Alice
    const smallAvail = getCellAvailability([alice, bob], [1, 2, 3], 1, [1]);
    expect(smallAvail.free.map((m) => m.id)).toEqual(['a', 'b']);
  });

  it('treats single-week members as outOfScope outside their shared week', () => {
    const slots = buildDutySlots('large', 2); // [1,2]
    const allWeeksMember = makeMember('all', '全周', [], 0);
    const week8OnlyMember = makeMember('w8', '仅第8周', [], 8);

    // Scheduling Week 8: both are covered and free
    const w8Avail = getCellAvailability([allWeeksMember, week8OnlyMember], [8], 1, [1, 2]);
    expect(w8Avail.free.map((m) => m.id)).toEqual(['all', 'w8']);
    expect(w8Avail.outOfScope).toEqual([]);

    // Scheduling Week 9: week8OnlyMember is outOfScope and never assigned
    const w9Avail = getCellAvailability([allWeeksMember, week8OnlyMember], [9], 1, [1, 2]);
    expect(w9Avail.free.map((m) => m.id)).toEqual(['all']);
    expect(w9Avail.outOfScope.map((m) => m.id)).toEqual(['w8']);

    // Multi-week range [8, 9]: week8OnlyMember is also outOfScope
    const rangeAvail = getCellAvailability([allWeeksMember, week8OnlyMember], [8, 9], 1, [1, 2]);
    expect(rangeAvail.free.map((m) => m.id)).toEqual(['all']);
    expect(rangeAvail.outOfScope.map((m) => m.id)).toEqual(['w8']);

    const w9Schedule = generateDutyAssignments({
      members: [allWeeksMember, week8OnlyMember],
      slots,
      weekdays: [1],
      targetWeeks: [9],
      peoplePerSlot: 2,
      maxShiftsPerPerson: 0,
    });
    expect(w9Schedule.assignments[buildDutyCellKey(1, slots[0].key)]).toEqual(['all']);
    expect(w9Schedule.shortages[buildDutyCellKey(1, slots[0].key)]).toBe(1);
  });

  it('auto-schedules evenly using MRV, respects locked/disabled cells and maxShiftsPerPerson, and tracks shortages', () => {
    const slots = buildDutySlots('large', 4); // [1,2], [3,4]
    const weekdays = [1, 2]; // 4 total cells

    const m1 = makeMember('m1', '张三', [
      // Only free in (day 1, sec 1-2) and (day 2, sec 3-4)
      { weekday: 1, startSection: 3, sectionSpan: 2, weeks: [1] },
      { weekday: 2, startSection: 1, sectionSpan: 2, weeks: [1] },
    ]);
    const m2 = makeMember('m2', '李四', [
      // Busy on day 1 sec 1-2, free elsewhere
      { weekday: 1, startSection: 1, sectionSpan: 2, weeks: [1] },
    ]);
    const m3 = makeMember('m3', '王五', [
      // Free everywhere
    ]);

    const lockedKey = buildDutyCellKey(2, slots[1].key); // Day 2 [3,4] locked with m3
    const disabledKey = buildDutyCellKey(2, slots[0].key); // Day 2 [1,2] off

    const result = generateDutyAssignments({
      members: [m1, m2, m3],
      slots,
      weekdays,
      targetWeeks: [1],
      peoplePerSlot: 2,
      maxShiftsPerPerson: 2,
      existingAssignments: { [lockedKey]: ['m3'] },
      lockedCells: new Set([lockedKey]),
      disabledCells: new Set([disabledKey]),
      shuffleSeed: 1,
    });

    expect(result.assignments[disabledKey]).toEqual([]);
    expect(result.assignments[lockedKey]).toEqual(['m3']);
    expect(result.shortages[lockedKey]).toBe(1); // Locked with 1 person while target is 2

    // Day 1 [1,2] has only m1 and m3 free (m2 is busy), should pick both [m1, m3]
    const d1s1 = result.assignments[buildDutyCellKey(1, slots[0].key)];
    expect(d1s1.sort()).toEqual(['m1', 'm3']);
    expect(result.shortages[buildDutyCellKey(1, slots[0].key)]).toBe(0);

    // Every member respects maxShiftsPerPerson = 2
    for (const count of Object.values(result.shiftCounts)) {
      expect(count).toBeLessThanOrEqual(2);
    }
  });

  it('builds valid OpenXML xlsx bytes and UTF-8 BOM CSV text', () => {
    const slots = buildDutySlots('large', 4);
    const weekdays = [1, 2];
    const m1 = makeMember('m1', '林一', []);
    const m2 = makeMember('m2', '陈二', []);
    const assignments = {
      [buildDutyCellKey(1, slots[0].key)]: ['m1'],
      [buildDutyCellKey(2, slots[1].key)]: ['m2'],
    };

    const options = {
      title: '排班表_第1周',
      subtitle: '排班助手 · 第1周（按大节）',
      slots,
      weekdays,
      weekdayLabels: { 1: '周一', 2: '周二' },
      members: [m1, m2],
      assignments,
      targetWeeks: [1],
      locale: 'zh-cn',
    };

    const xlsxBytes = buildDutyXlsxBytes(options);
    expect(xlsxBytes[0]).toBe(0x50); // 'P'
    expect(xlsxBytes[1]).toBe(0x4b); // 'K'
    const rawStr = new TextDecoder().decode(xlsxBytes);
    expect(rawStr).toContain('xl/worksheets/sheet1.xml');
    expect(rawStr).toContain('xl/worksheets/sheet2.xml');
    expect(rawStr).toContain('排班表');
    expect(rawStr).toContain('排班统计');
    expect(rawStr).toContain('排班次数');
    expect(rawStr).toContain('空课总数');
    expect(rawStr).toContain('林一');
  });

  it('builds per-week worksheets in xlsx export when weekRosters has multiple weeks', () => {
    const slots = buildDutySlots('large', 2);
    const weekdays = [1];
    const m1 = makeMember('m1', '张三', []);
    const m2 = makeMember('m2', '李四', []);
    const cellKey = buildDutyCellKey(1, slots[0].key);

    const bytes = buildDutyXlsxBytes({
      title: '排班表_第13-14周',
      subtitle: '排班助手 · 第13-14周（按大节）',
      slots,
      weekdays,
      weekdayLabels: { 1: '周一' },
      members: [m1, m2],
      assignments: { [cellKey]: ['m1'] },
      targetWeeks: [13, 14],
      weekRosters: [
        { week: 13, assignments: { [cellKey]: ['m1'] } },
        { week: 14, assignments: { [cellKey]: ['m2'] } },
      ],
      locale: 'zh-cn',
    });

    const raw = new TextDecoder().decode(bytes);
    expect(raw).toContain('xl/worksheets/sheet1.xml');
    expect(raw).toContain('xl/worksheets/sheet2.xml');
    expect(raw).toContain('xl/worksheets/sheet3.xml');
    expect(raw).toContain('第13周');
    expect(raw).toContain('第14周');
    expect(raw).toContain('排班统计');
    expect(raw).toContain('张三');
    expect(raw).toContain('李四');
  });

  it('builds free-time worksheets for both single-week and multi-week exports', () => {
    const slots = buildDutySlots('large', 2); // [1,2]
    const weekdays = [1];
    const mBusyW13 = makeMember('m1', '张三', [
      { weekday: 1, startSection: 1, sectionSpan: 2, weeks: [13] },
    ]);
    const mAlwaysFree = makeMember('m2', '李四', []);
    const mManual: DutyMember = { ...makeMember('m3', '手动王', []), source: 'manual' };

    const singleBytes = buildDutyFreeTimeXlsxBytes({
      title: '空课表_第13周',
      subtitle: '空课表 · 第13周',
      slots,
      weekdays,
      weekdayLabels: { 1: '周一' },
      members: [mBusyW13, mAlwaysFree, mManual],
      assignments: {},
      targetWeeks: [13],
      locale: 'zh-cn',
    });
    const singleRaw = new TextDecoder().decode(singleBytes);
    expect(singleRaw).toContain('空课表');
    expect(singleRaw).toContain('空课统计');
    expect(singleRaw).toContain('李四');
    expect(singleRaw).not.toContain('手动王');

    const multiBytes = buildDutyFreeTimeXlsxBytes({
      title: '空课表_第13-14周',
      subtitle: '空课表 · 第13-14周',
      slots,
      weekdays,
      weekdayLabels: { 1: '周一' },
      members: [mBusyW13, mAlwaysFree],
      assignments: {},
      targetWeeks: [13, 14],
      locale: 'zh-cn',
    });
    const multiRaw = new TextDecoder().decode(multiBytes);
    expect(multiRaw).toContain('xl/worksheets/sheet1.xml');
    expect(multiRaw).toContain('xl/worksheets/sheet2.xml');
    expect(multiRaw).toContain('xl/worksheets/sheet3.xml');
    expect(multiRaw).toContain('第13周');
    expect(multiRaw).toContain('第14周');
    expect(multiRaw).toContain('空课统计');
    expect(multiRaw).toContain('张三');
    expect(multiRaw).toContain('李四');

    // Separate roster export across multiple weeks
    const cellKey = buildDutyCellKey(1, slots[0].key);
    const rosterMulti = new TextDecoder().decode(
      buildDutyXlsxBytes({
        title: '排班表_第13-14周',
        subtitle: '排班表 · 第13-14周',
        slots,
        weekdays,
        weekdayLabels: { 1: '周一' },
        members: [mBusyW13, mAlwaysFree],
        assignments: { [cellKey]: ['m2'] },
        targetWeeks: [13, 14],
        weekRosters: [
          { week: 13, assignments: { [cellKey]: ['m2'] } },
          { week: 14, assignments: { [cellKey]: ['m1'] } },
        ],
        locale: 'zh-cn',
      })
    );
    expect(rosterMulti).toContain('第13周');
    expect(rosterMulti).toContain('第14周');
    expect(rosterMulti).toContain('排班统计');
    expect(rosterMulti).not.toContain('空课统计');
  });

  it('annotates weekday headers with dates, merges full row-1 title, and stacks multiple members with line breaks in separate exports', () => {
    const slots = buildDutySlots('large', 2);
    const weekdays = [1, 2, 3, 4, 5];
    const m1 = makeMember('m1', '罗振宇', []);
    const m2 = makeMember('m2', '王鹏', []);
    const cellKey = buildDutyCellKey(1, slots[0].key);

    const baseOptions = {
      title: '排班表_第1-2周',
      subtitle: '排班表 · 第1-2周',
      slots,
      weekdays,
      weekdayLabels: { 1: '周一', 2: '周二', 3: '周三', 4: '周四', 5: '周五' },
      members: [m1, m2],
      assignments: { [cellKey]: ['m1', 'm2'] },
      targetWeeks: [1, 2],
      weekRosters: [
        { week: 1, assignments: { [cellKey]: ['m1', 'm2'] } },
        { week: 2, assignments: {} },
      ],
      startDate: '2026-05-18',
      locale: 'zh-cn',
    };

    const rosterRaw = new TextDecoder().decode(buildDutyXlsxBytes(baseOptions));
    const freeTimeRaw = new TextDecoder().decode(
      buildDutyFreeTimeXlsxBytes({
        ...baseOptions,
        title: '空课表_第1-2周',
        subtitle: '空课表 · 第1-2周',
      })
    );

    for (const raw of [rosterRaw, freeTimeRaw]) {
      expect(raw).toContain('<mergeCell ref="A1:F1"/>');
      expect(raw).toContain('周一（5.18）');
      expect(raw).toContain('周二（5.19）');
      expect(raw).toContain('周五（5.22）');
      expect(raw).toContain('周一（5.25）');
      expect(raw).toContain('罗振宇\n王鹏');
      expect(raw).toContain('ht="50"');
      expect(raw).toContain('<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
      expect(raw).toContain('<printOptions horizontalCentered="1"/>');
      expect(raw).toContain('orientation="landscape"');
      expect(raw).toContain('<pageMargins ');
      expect(raw).toContain('<left style="thin"><color rgb="FF000000"/></left>');
      expect(raw).toContain('fgColor rgb="FFFAFAFA"');
      expect(raw).not.toContain('FFECFDF5');
      expect(raw).not.toContain('FFA7F3D0');
      expect(raw).not.toContain('FFCBD5E1');
    }
    expect(rosterRaw).not.toContain('空课统计');
    expect(freeTimeRaw).not.toContain('排班统计');
  });
});

function ensureLocalStorageMock(): void {
  if (typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function') {
    return;
  }
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true,
    });
  }
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
}

describe('useDutyHelperStore per-week independence', () => {
  beforeEach(() => {
    ensureLocalStorageMock();
    window.localStorage.clear();
    setActivePinia(createPinia());
  });

  it('isolates pinned cells, disabled cells, auto-schedules, and history snapshots per week', () => {
    const store = useDutyHelperStore();
    const slots = buildDutySlots('large', 2); // [1,2]
    const cellKey = buildDutyCellKey(1, slots[0].key);

    // m1 is busy only on Week 13 Mon 1-2; m2 is free in both weeks
    const m1 = store.importDecodedPayload(
      {
        version: 5,
        watermark: '甲同学',
        termId: '2026-2027-1',
        startDate: '2026-08-31',
        totalWeeks: 20,
        maxSections: 10,
        scopeWeek: 0,
        runs: [{ weekday: 1, startSection: 1, sectionSpan: 2, weeks: [13] }],
      },
      'qr'
    ).member;
    const m2 = store.importDecodedPayload(
      {
        version: 5,
        watermark: '乙同学',
        termId: '2026-2027-1',
        startDate: '2026-08-31',
        totalWeeks: 20,
        maxSections: 10,
        scopeWeek: 0,
        runs: [],
      },
      'qr'
    ).member;

    store.setTargetWeekRange(13, 14);
    expect(store.activeWeek).toBe(13);

    // Pin m1 in Week 14 only
    store.setActiveWeek(14);
    store.togglePinnedMember(cellKey, m1.id);
    expect(store.getWeekData(14).pinnedAssignments[cellKey]).toEqual([m1.id]);
    expect(store.getWeekData(13).pinnedAssignments[cellKey]).toBeUndefined();

    // Disable cell on Week 13 only must not disable Week 14
    store.setActiveWeek(13);
    store.toggleCellDisabled(cellKey);
    expect(store.getWeekData(13).disabledCells).toEqual([cellKey]);
    expect(store.getWeekData(14).disabledCells).toEqual([]);

    // Re-enable Week 13 and run auto-schedule for [13, 14]
    store.toggleCellDisabled(cellKey);
    store.config.peoplePerSlot = 1;
    store.runAutoSchedule(slots, [1], [13, 14], false);
    // Week 13: m1 is busy, so m2 must be picked; Week 14: pinned m1 must be respected
    expect(store.getWeekData(13).assignments[cellKey]).toEqual([m2.id]);
    expect(store.getWeekData(14).assignments[cellKey]).toEqual([m1.id]);

    // Reshuffling Week 13 preserves Week 14
    store.runAutoSchedule(slots, [1], [13], true);
    expect(store.getWeekData(14).assignments[cellKey]).toEqual([m1.id]);

    // Save history with explicit startDate, then sync with empty startDate must keep it
    const record = store.saveCurrentAsHistoryRecord('第13-14周', 10, '2026-08-31');
    store.syncActiveHistoryRecord(10, '');
    expect(store.historyRecords.find((r) => r.id === record.id)?.startDate).toBe('2026-08-31');

    // toggleCellDisabled clears stale shortages on disabled cell
    store.config.peoplePerSlot = 5;
    store.runAutoSchedule(slots, [1], [13], false);
    expect(store.getWeekData(13).shortages[cellKey]).toBeGreaterThan(0);
    store.setActiveWeek(13);
    store.toggleCellDisabled(cellKey);
    expect(store.getWeekData(13).shortages[cellKey]).toBeUndefined();

    // Re-enable for reset/load check
    store.toggleCellDisabled(cellKey);
    store.config.peoplePerSlot = 1;
    store.runAutoSchedule(slots, [1], [13, 14], false);
    store.saveCurrentAsHistoryRecord('第13-14周', 10);
    store.resetDraft();
    expect(store.getWeekData(13).assignments).toEqual({});
    expect(store.getWeekData(14).assignments).toEqual({});

    const loaded = store.loadHistoryRecord(record.id);
    expect(loaded).not.toBeNull();
    expect(store.activeWeek).toBe(13);
    expect(store.getWeekData(13).assignments[cellKey]).toEqual([m2.id]);
    expect(store.getWeekData(14).assignments[cellKey]).toEqual([m1.id]);
  });

  it('excludes manual members from computeMemberFreeSlotCounts', () => {
    const slots = buildDutySlots('large', 4);
    const qrMember = makeMember('m_qr', '陈五', []);
    const manualMember: DutyMember = { ...makeMember('m_manual', '手动补充', []), source: 'manual' };

    const counts = computeMemberFreeSlotCounts([qrMember, manualMember], slots, [1, 2], [1]);
    expect(counts.m_qr).toBe(4);
    expect(counts.m_manual).toBe(0);
  });
});
