import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as endpoints from '@/api/endpoints';
import type { ScheduleResponse, TermConfig } from '@/api/types';
import CoupleSpacePanel from '@/components/features/CoupleSpacePanel.vue';
import {
  computeSharedFreeClockRanges,
  mergeCoupleDisplayCourses,
  placeWeekGridBlocks,
} from '@/domain/scheduleEngine';
import { i18n } from '@/i18n';
import { signOutAccount, switchActiveAccount } from '@/stores/accountSession';
import { useAuthStore, type StoredAccount } from '@/stores/auth';
import {
  readAccountSection,
  writeAccountSection,
  type ScheduleBootSnapshot,
} from '@/platform/localDataStore';
import { useCoupleSpaceStore } from '@/stores/coupleSpace';
import { useCustomCoursesStore } from '@/stores/customCourses';
import { useScheduleStore } from '@/stores/schedule';

function seedScheduleCache(accountId: string, rawJson: string): void {
  writeAccountSection(accountId, 'scheduleCache', JSON.parse(rawJson) as unknown);
}

function ensureLocalStorageMock(): void {
  if (typeof window.localStorage?.getItem === 'function') return;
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
  Object.defineProperty(window, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
}

function makeAccount(id: string, name: string, studentId: string): StoredAccount {
  const [school, account] = id.split(':');
  return {
    id,
    school,
    account,
    sessionToken: `tok_${account}`,
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    encryptedCredential: 'xykcb-cred1.testkey.abc',
    user: {
      school,
      name,
      studentId,
    },
    lastActiveAt: Date.now(),
  };
}

function makeTerm(termId: string, startDate: string): TermConfig {
  return {
    termId,
    name: termId,
    startDate,
    currentWeek: 1,
    totalWeeks: 20,
    mergeableSections: ['1-2', '3-4'],
    timeSlots: [
      { section: 1, start: '08:00', end: '08:45', periodGroup: 1 },
      { section: 2, start: '08:55', end: '09:40', periodGroup: 1 },
      { section: 3, start: '10:00', end: '10:45', periodGroup: 2 },
      { section: 4, start: '10:55', end: '11:40', periodGroup: 2 },
    ],
  };
}

function makeSchedule(
  term: TermConfig,
  courses: ScheduleResponse['courses']
): ScheduleResponse {
  return {
    currentTermId: term.termId,
    activeTermId: term.termId,
    availableTerms: [{ termId: term.termId, name: term.name || term.termId }],
    terms: [term],
    courses,
    unscheduledCourses: [],
  };
}

describe('coupleSpace store & primary-secondary schedule merging', () => {
  beforeEach(() => {
    ensureLocalStorageMock();
    window.localStorage.clear();
    setActivePinia(createPinia());
    vi.spyOn(endpoints, 'getSchools').mockResolvedValue({ schools: [] });
    vi.spyOn(endpoints, 'getSchedule').mockResolvedValue({
      currentTermId: '2025-2026-2',
      activeTermId: '2025-2026-2',
      availableTerms: [],
      terms: [],
      courses: [],
      unscheduledCourses: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces distinct accounts for bind, supports unbind, and prunes on sign-out', () => {
    const authStore = useAuthStore();
    authStore.accounts = [
      makeAccount('hnit:stu1', '林小雨', '20230001'),
      makeAccount('hnit:stu2', '林小雨', '20230002'),
    ];
    authStore.activeAccountId = 'hnit:stu1';

    const coupleStore = useCoupleSpaceStore();
    expect(coupleStore.bind('hnit:stu1', 'hnit:stu1')).toBe(false);
    expect(coupleStore.isBound).toBe(false);

    expect(coupleStore.bind('hnit:stu1', 'hnit:stu2')).toBe(true);
    expect(coupleStore.isBound).toBe(true);
    expect(coupleStore.isActivePrimary).toBe(true);
    expect(coupleStore.getAccountRole('hnit:stu1')).toBe('primary');
    expect(coupleStore.getAccountRole('hnit:stu2')).toBe('secondary');

    switchActiveAccount('hnit:stu2');
    expect(coupleStore.isActivePrimary).toBe(false);
    coupleStore.unbind();
    expect(coupleStore.isBound).toBe(false);

    expect(coupleStore.bind('hnit:stu2', 'hnit:stu1')).toBe(true);
    expect(coupleStore.isActivePrimary).toBe(true);

    signOutAccount('hnit:stu1');
    expect(coupleStore.isBound).toBe(false);
    expect(coupleStore.binding).toBeNull();
  });

  it('merges partner cached & custom courses only when primary is active, excludes rose on primary, and puts primary on top on conflict', () => {
    const term = makeTerm('2025-2026-2', '2026-03-02');
    const primarySchedule = makeSchedule(term, [
      {
        id: 'shared_course_id',
        termId: '2025-2026-2',
        name: '操作系统原理',
        teacher: '张海涛',
        location: '计A302',
        weekday: 1,
        sections: [1, 2],
        weeks: [1, 2],
      },
    ]);
    const secondarySchedule = makeSchedule(term, [
      {
        id: 'shared_course_id',
        termId: '2025-2026-2',
        name: '大学英语视听说',
        teacher: '李敏',
        location: '外语楼201',
        weekday: 1,
        sections: [1, 2],
        weeks: [1, 2],
      },
      {
        id: 'partner_only',
        termId: '2025-2026-2',
        name: '宏观经济学',
        teacher: '王芳',
        location: '经管405',
        weekday: 2,
        sections: [3, 4],
        weeks: [1],
      },
    ]);

    seedScheduleCache(
      'hnit:stu1',
      JSON.stringify({ data: primarySchedule, selectedTermId: '2025-2026-2', cachedAt: Date.now() })
    );
    seedScheduleCache(
      'hnit:stu2',
      JSON.stringify({ data: secondarySchedule, selectedTermId: '2025-2026-2', cachedAt: Date.now() })
    );

    const authStore = useAuthStore();
    authStore.accounts = [
      makeAccount('hnit:stu1', '张三', '20230001'),
      makeAccount('hnit:stu2', '李四', '20230002'),
    ];
    authStore.activeAccountId = 'hnit:stu1';

    const customStore = useCustomCoursesStore();
    customStore.upsert('hnit:stu2', {
      type: 'add',
      targetHash: '',
      termId: '2025-2026-2',
      name: '音乐鉴赏（选修）',
      location: '艺术楼101',
      teacher: '陈老师',
      weekday: 3,
      sections: [1, 2],
      weeks: [1],
    });

    const coupleStore = useCoupleSpaceStore();
    coupleStore.bind('hnit:stu1', 'hnit:stu2');

    const scheduleStore = useScheduleStore();
    vi.spyOn(scheduleStore, 'refreshPartner').mockResolvedValue();
    vi.spyOn(scheduleStore, 'refresh').mockResolvedValue();
    scheduleStore.loadForAccount();

    expect(coupleStore.isActivePrimary).toBe(true);
    expect(scheduleStore.weekCourses.length).toBe(4);

    const primaryCourses = scheduleStore.weekCourses.filter((c) => c.ownerRole === 'primary');
    const secondaryCourses = scheduleStore.weekCourses.filter((c) => c.ownerRole === 'secondary');
    expect(primaryCourses.length).toBe(1);
    expect(secondaryCourses.length).toBe(3);
    expect(primaryCourses.every((c) => c.tone !== 'rose' && c.tone !== 'couple')).toBe(true);
    expect(secondaryCourses.every((c) => c.tone === 'couple')).toBe(true);
    expect(secondaryCourses.map((c) => c.name)).toContain('音乐鉴赏（选修）');
    expect(secondaryCourses[0].id).toMatch(/^couple:hnit:stu2:/);

    const blocks = placeWeekGridBlocks({
      courses: scheduleStore.weekCourses,
      visibleDayCount: 5,
      useLargeSection: true,
      largeSectionInfo: scheduleStore.largeSectionInfo,
      timeSlots: scheduleStore.timeSlots,
    });
    const mondayConflict = blocks.find((b) => b.gridColumn === 2 && b.rowStart === 1);
    expect(mondayConflict).toBeDefined();
    expect(mondayConflict?.overlapCount).toBe(2);
    expect(mondayConflict?.course.ownerRole).toBe('primary');
    expect(mondayConflict?.courses.map((c) => c.ownerRole)).toEqual(['primary', 'secondary']);

    const tuesdayPartner = blocks.find((b) => b.gridColumn === 3 && b.rowStart === 2);
    expect(tuesdayPartner?.course.name).toBe('宏观经济学');
    expect(tuesdayPartner?.course.ownerRole).toBe('secondary');

    // Switching to secondary shows ONLY secondary's own courses (no couple merging)
    switchActiveAccount('hnit:stu2');
    expect(coupleStore.isActivePrimary).toBe(false);
    expect(scheduleStore.weekCourses.every((c) => !c.ownerRole)).toBe(true);
    expect(scheduleStore.weekCourses.map((c) => c.name)).not.toContain('操作系统原理');
  });

  it('aligns partner week numbers across differing term startDates', () => {
    const primaryTerm = makeTerm('2025-2026-2', '2026-03-02');
    const partnerTerm = makeTerm('2025-2026-2-alt', '2026-03-09'); // 1 week later

    seedScheduleCache(
      'hnit:stu1',
      JSON.stringify({
        data: makeSchedule(primaryTerm, [
          {
            id: 'p1',
            termId: '2025-2026-2',
            name: '主账号课程',
            teacher: '',
            location: '',
            weekday: 1,
            sections: [1, 2],
            weeks: [2],
          },
        ]),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );
    seedScheduleCache(
      'hnit:stu2',
      JSON.stringify({
        data: makeSchedule(partnerTerm, [
          {
            id: 's1',
            termId: '2025-2026-2-alt',
            name: '从账号错峰周课程',
            teacher: '',
            location: '',
            weekday: 2,
            sections: [1, 2],
            weeks: [1], // partner week 1 == primary week 2
          },
        ]),
        selectedTermId: '2025-2026-2-alt',
        cachedAt: Date.now(),
      })
    );

    const authStore = useAuthStore();
    authStore.accounts = [
      makeAccount('hnit:stu1', '张三', '20230001'),
      makeAccount('hnit:stu2', '李四', '20230002'),
    ];
    authStore.activeAccountId = 'hnit:stu1';

    const coupleStore = useCoupleSpaceStore();
    coupleStore.bind('hnit:stu1', 'hnit:stu2');

    const scheduleStore = useScheduleStore();
    vi.spyOn(scheduleStore, 'refreshPartner').mockResolvedValue();
    vi.spyOn(scheduleStore, 'refresh').mockResolvedValue();
    scheduleStore.loadForAccount();

    scheduleStore.setWeek(1);
    expect(scheduleStore.weekCourses.map((c) => c.name)).toEqual([]);

    scheduleStore.setWeek(2);
    expect(scheduleStore.weekCourses.map((c) => c.name)).toEqual([
      '主账号课程',
      '从账号错峰周课程',
    ]);
  });

  it('keeps plain ownerName without studentId suffix and allows cross-account override & restore', () => {
    const term = makeTerm('2025-2026-2', '2026-03-02');
    seedScheduleCache(
      'hnit:stu1',
      JSON.stringify({
        data: makeSchedule(term, []),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );
    seedScheduleCache(
      'hnit:stu2',
      JSON.stringify({
        data: makeSchedule(term, [
          {
            id: 'partner_remote_1',
            termId: '2025-2026-2',
            name: '大学物理',
            teacher: '赵老师',
            location: '理A101',
            weekday: 2,
            sections: [1, 2],
            weeks: [1],
          },
        ]),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );

    const authStore = useAuthStore();
    authStore.accounts = [
      makeAccount('hnit:stu1', '林小雨', 'r'),
      makeAccount('hnit:stu2', '林小雨', '3'),
    ];
    authStore.activeAccountId = 'hnit:stu1';

    const coupleStore = useCoupleSpaceStore();
    coupleStore.bind('hnit:stu1', 'hnit:stu2');

    const customStore = useCustomCoursesStore();
    const scheduleStore = useScheduleStore();
    vi.spyOn(scheduleStore, 'refreshPartner').mockResolvedValue();
    vi.spyOn(scheduleStore, 'refresh').mockResolvedValue();
    scheduleStore.loadForAccount();

    const partnerCourse = scheduleStore.weekCourses.find((c) => c.rawId === 'partner_remote_1');
    expect(partnerCourse).toBeDefined();
    expect(partnerCourse?.ownerName).toBe('林小雨');

    // Cross-account override stored under partner's accountId targeting partnerCourse.rawId
    const override = customStore.upsert(partnerCourse!.ownerAccountId!, {
      type: 'override',
      targetHash: partnerCourse!.rawId!,
      termId: partnerCourse!.termId,
      name: '大学物理（调整教室）',
      location: '理B202',
      teacher: '赵老师',
      weekday: 2,
      sections: [1, 2],
      weeks: [1],
    });

    expect(customStore.getForTerm('hnit:stu1', '2025-2026-2')).toHaveLength(0);
    expect(customStore.getForTerm('hnit:stu2', '2025-2026-2')).toHaveLength(1);

    expect(override).not.toBeNull();
    const updated = scheduleStore.weekCourses.find((c) => c.rawId === 'partner_remote_1');
    expect(updated?.name).toBe('大学物理（调整教室）');
    expect(updated?.location).toBe('理B202');
    expect(updated?.customType).toBe('override');
    expect(updated?.customId).toBe(override!.id);
    expect(updated?.ownerAccountId).toBe('hnit:stu2');

    // Removing the override from partner's account restores the original course
    customStore.remove(updated!.ownerAccountId!, updated!.customId!);
    const restored = scheduleStore.weekCourses.find((c) => c.rawId === 'partner_remote_1');
    expect(restored?.name).toBe('大学物理');
    expect(restored?.location).toBe('理A101');
    expect(restored?.customType).toBeUndefined();
  });

  it('strictly restricts cross-account course modification to the active primary account', () => {
    const authStore = useAuthStore();
    authStore.accounts = [
      makeAccount('hnit:stu1', '我', '20230001'),
      makeAccount('hnit:stu2', 'TA', '20230002'),
      makeAccount('hnit:stu3', '第三人', '20230003'),
    ];
    authStore.activeAccountId = 'hnit:stu1';

    const coupleStore = useCoupleSpaceStore();
    coupleStore.bind('hnit:stu1', 'hnit:stu2');

    // Active = primary ("我"): can modify self and bound secondary ("TA"), not third account
    expect(coupleStore.canModifyAccountCourses('hnit:stu1')).toBe(true);
    expect(coupleStore.canModifyAccountCourses('hnit:stu2')).toBe(true);
    expect(coupleStore.canModifyAccountCourses('hnit:stu3')).toBe(false);

    // Active = secondary ("TA"): can ONLY modify self, NEVER primary ("我") or third account
    switchActiveAccount('hnit:stu2');
    expect(coupleStore.canModifyAccountCourses('hnit:stu2')).toBe(true);
    expect(coupleStore.canModifyAccountCourses('hnit:stu1')).toBe(false);
    expect(coupleStore.canModifyAccountCourses('hnit:stu3')).toBe(false);

    // Active = third account: cannot modify primary or secondary
    switchActiveAccount('hnit:stu3');
    expect(coupleStore.canModifyAccountCourses('hnit:stu3')).toBe(true);
    expect(coupleStore.canModifyAccountCourses('hnit:stu1')).toBe(false);
    expect(coupleStore.canModifyAccountCourses('hnit:stu2')).toBe(false);

    // Switch back to primary, unbind -> can no longer modify former secondary
    switchActiveAccount('hnit:stu1');
    expect(coupleStore.canModifyAccountCourses('hnit:stu2')).toBe(true);
    coupleStore.unbind();
    expect(coupleStore.canModifyAccountCourses('hnit:stu2')).toBe(false);
  });

  it('merges visually identical courses under active primary into a single shared block instead of overlapping', () => {
    const primaryTerm = makeTerm('2025-2026-2', '2026-03-02');
    const partnerTerm = makeTerm('2025-2026-2-alt', '2026-03-09'); // 1 week later

    seedScheduleCache(
      'hnit:stu1',
      JSON.stringify({
        data: makeSchedule(primaryTerm, [
          {
            id: 'same_p',
            termId: '2025-2026-2',
            name: '高等数学',
            teacher: '刘教授',
            location: '教A101',
            weekday: 1,
            sections: [1, 2],
            weeks: [2, 3],
          },
          {
            id: 'diff_loc_p',
            termId: '2025-2026-2',
            name: '计算机网络',
            teacher: '陈老师',
            location: '计B201',
            weekday: 2,
            sections: [1, 2],
            weeks: [1, 2],
          },
        ]),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );
    seedScheduleCache(
      'hnit:stu2',
      JSON.stringify({
        data: makeSchedule(partnerTerm, [
          {
            id: 'same_s',
            termId: '2025-2026-2-alt',
            name: '高等数学',
            teacher: '刘教授',
            location: '教A101',
            weekday: 1,
            sections: [1, 2],
            weeks: [1, 2], // partner weeks 1-2 == primary weeks 2-3
          },
          {
            id: 'diff_loc_s',
            termId: '2025-2026-2-alt',
            name: '计算机网络',
            teacher: '陈老师',
            location: '计B305', // different location -> should NOT merge!
            weekday: 2,
            sections: [1, 2],
            weeks: [1, 2],
          },
        ]),
        selectedTermId: '2025-2026-2-alt',
        cachedAt: Date.now(),
      })
    );

    const authStore = useAuthStore();
    authStore.accounts = [
      makeAccount('hnit:stu1', '我', '20230001'),
      makeAccount('hnit:stu2', 'TA', '20230002'),
    ];
    authStore.activeAccountId = 'hnit:stu1';

    const coupleStore = useCoupleSpaceStore();
    coupleStore.bind('hnit:stu1', 'hnit:stu2');

    const scheduleStore = useScheduleStore();
    vi.spyOn(scheduleStore, 'refreshPartner').mockResolvedValue();
    vi.spyOn(scheduleStore, 'refresh').mockResolvedValue();
    scheduleStore.loadForAccount();

    expect(scheduleStore.mergedCourses).toHaveLength(3);
    const sharedCourse = scheduleStore.mergedCourses.find((c) => c.name === '高等数学');
    expect(sharedCourse?.isSharedWithPartner).toBe(true);
    expect(sharedCourse?.sharedPartnerName).toBe('TA');
    expect(sharedCourse?.ownerRole).toBe('primary');

    scheduleStore.setWeek(2);
    expect(scheduleStore.weekCourses.filter((c) => c.name === '高等数学')).toHaveLength(1);

    const blocks = placeWeekGridBlocks({
      courses: scheduleStore.weekCourses,
      visibleDayCount: 5,
      useLargeSection: true,
      largeSectionInfo: scheduleStore.largeSectionInfo,
      timeSlots: scheduleStore.timeSlots,
    });
    const sharedBlock = blocks.find((b) => b.gridColumn === 2 && b.rowStart === 1);
    expect(sharedBlock?.overlapCount).toBe(1);
    expect(sharedBlock?.course.isSharedWithPartner).toBe(true);

    const diffLocBlock = blocks.find((b) => b.gridColumn === 3 && b.rowStart === 1);
    expect(diffLocBlock?.overlapCount).toBe(2);
    expect(diffLocBlock?.course.isSharedWithPartner).toBeUndefined();

    // Switching to secondary does NOT merge or mark shared
    switchActiveAccount('hnit:stu2');
    expect(scheduleStore.mergedCourses.every((c) => !c.isSharedWithPartner)).toBe(true);
  });

  it('does not fall back to an unrelated partner term when primary has termId and startDate', () => {
    const primaryTerm = makeTerm('2025-2026-2', '2026-03-02');
    const unrelatedPartnerTerm = makeTerm('2024-2025-1', '2024-09-02');

    seedScheduleCache(
      'hnit:stu1',
      JSON.stringify({
        data: makeSchedule(primaryTerm, [
          {
            id: 'p_only',
            termId: '2025-2026-2',
            name: '操作系统',
            teacher: '李老师',
            location: '计A101',
            weekday: 1,
            sections: [1, 2],
            weeks: [1],
          },
        ]),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );
    seedScheduleCache(
      'hnit:stu2',
      JSON.stringify({
        data: makeSchedule(unrelatedPartnerTerm, [
          {
            id: 'old_partner_course',
            termId: '2024-2025-1',
            name: '旧学期课程',
            teacher: '王老师',
            location: '教B202',
            weekday: 1,
            sections: [1, 2],
            weeks: [1],
          },
        ]),
        selectedTermId: '2024-2025-1',
        cachedAt: Date.now(),
      })
    );

    const authStore = useAuthStore();
    authStore.accounts = [
      makeAccount('hnit:stu1', '我', '20230001'),
      makeAccount('hnit:stu2', 'TA', '20230002'),
    ];
    authStore.activeAccountId = 'hnit:stu1';

    const coupleStore = useCoupleSpaceStore();
    coupleStore.bind('hnit:stu1', 'hnit:stu2');

    const scheduleStore = useScheduleStore();
    vi.spyOn(scheduleStore, 'refreshPartner').mockResolvedValue();
    vi.spyOn(scheduleStore, 'refresh').mockResolvedValue();
    scheduleStore.loadForAccount();

    expect(scheduleStore.partnerTermConfig).toBeNull();
    expect(scheduleStore.mergedCourses.map((c) => c.name)).toEqual(['操作系统']);
  });

  it('extends timeSlots with partner higher sections when Couple Space is active', () => {
    const primaryTerm = makeTerm('2025-2026-2', '2026-03-02');
    const partnerTerm: TermConfig = {
      ...makeTerm('2025-2026-2', '2026-03-02'),
      mergeableSections: ['1-2', '3-4', '5-6'],
      timeSlots: [
        ...primaryTerm.timeSlots,
        { section: 5, start: '14:00', end: '14:45', periodGroup: 3 },
        { section: 6, start: '14:55', end: '15:40', periodGroup: 3 },
      ],
    };

    seedScheduleCache(
      'hnit:stu1',
      JSON.stringify({
        data: makeSchedule(primaryTerm, []),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );
    seedScheduleCache(
      'hnit:stu2',
      JSON.stringify({
        data: makeSchedule(partnerTerm, []),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );

    const authStore = useAuthStore();
    authStore.accounts = [
      makeAccount('hnit:stu1', '我', '20230001'),
      makeAccount('hnit:stu2', 'TA', '20230002'),
    ];
    authStore.activeAccountId = 'hnit:stu1';

    const coupleStore = useCoupleSpaceStore();
    coupleStore.bind('hnit:stu1', 'hnit:stu2');

    const scheduleStore = useScheduleStore();
    vi.spyOn(scheduleStore, 'refreshPartner').mockResolvedValue();
    vi.spyOn(scheduleStore, 'refresh').mockResolvedValue();
    scheduleStore.loadForAccount();

    expect(scheduleStore.timeSlots.map((s) => s.section)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('updates Couple Space draft primary and secondary when switching active account', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);

    const authStore = useAuthStore();
    authStore.accounts = [
      makeAccount('hnit:stu1', '张三', '20230001'),
      makeAccount('hnit:stu2', '李四', '20230002'),
    ];
    authStore.activeAccountId = 'hnit:stu1';

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }],
    });
    await router.push('/features/couple');
    await router.isReady();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const app = createApp(CoupleSpacePanel);
    app.use(pinia);
    app.use(router);
    app.use(i18n);
    app.mount(container);

    try {
      await nextTick();
      const getNames = () => ({
        primary: container.querySelector('.couple-person.is-primary .couple-person-name')?.textContent?.trim(),
        secondary: container.querySelector('.couple-person.is-secondary .couple-person-name')?.textContent?.trim(),
      });

      expect(getNames()).toEqual({ primary: '张三', secondary: '李四' });

      switchActiveAccount('hnit:stu2');
      await nextTick();
      expect(getNames()).toEqual({ primary: '李四', secondary: '张三' });
    } finally {
      app.unmount();
      container.remove();
    }
  });

  it('keeps primary timeSlots untouched and avoids false shared merging for cross-school couples', () => {
    const hnitTerm: TermConfig = {
      termId: '2025-2026-2',
      name: '2025-2026-2',
      startDate: '2026-03-02',
      currentWeek: 1,
      totalWeeks: 20,
      mergeableSections: ['1-2', '3-4', '5-6', '7-8', '9-10'],
      timeSlots: [
        { section: 1, start: '08:30', end: '09:15', periodGroup: 1 },
        { section: 2, start: '09:20', end: '10:05', periodGroup: 1 },
        { section: 3, start: '10:25', end: '11:10', periodGroup: 2 },
        { section: 4, start: '11:15', end: '12:00', periodGroup: 2 },
        { section: 5, start: '14:00', end: '14:45', periodGroup: 3 },
        { section: 6, start: '14:50', end: '15:35', periodGroup: 3 },
        { section: 7, start: '15:55', end: '16:40', periodGroup: 4 },
        { section: 8, start: '16:45', end: '17:30', periodGroup: 4 },
        { section: 9, start: '19:00', end: '19:45', periodGroup: 5 },
        { section: 10, start: '19:50', end: '20:35', periodGroup: 5 },
      ],
    };
    const hynuTerm: TermConfig = {
      termId: '2025-2026-2',
      name: '2025-2026-2',
      startDate: '2026-03-02',
      currentWeek: 1,
      totalWeeks: 20,
      mergeableSections: ['1-2', '3-4', '5-6', '7-8', '9-10', '11-12'],
      timeSlots: [
        ...hnitTerm.timeSlots,
        { section: 11, start: '21:20', end: '22:05', periodGroup: 6 },
        { section: 12, start: '22:15', end: '23:00', periodGroup: 6 },
      ],
    };

    seedScheduleCache(
      'hnit:stu1',
      JSON.stringify({
        data: makeSchedule(hnitTerm, [
          {
            id: 'p_math',
            termId: '2025-2026-2',
            name: '高等数学',
            teacher: '张老师',
            location: '一教101',
            weekday: 1,
            sections: [1, 2],
            weeks: [1],
          },
        ]),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );
    seedScheduleCache(
      'hynu:stu2',
      JSON.stringify({
        data: makeSchedule(hynuTerm, [
          {
            id: 's_math',
            termId: '2025-2026-2',
            name: '高等数学',
            teacher: '张老师',
            location: '一教101',
            weekday: 1,
            sections: [1, 2],
            weeks: [1],
          },
        ]),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );

    const authStore = useAuthStore();
    authStore.accounts = [
      makeAccount('hnit:stu1', '我', '20230001'),
      makeAccount('hynu:stu2', 'TA', '20230002'),
    ];
    authStore.activeAccountId = 'hnit:stu1';

    const coupleStore = useCoupleSpaceStore();
    coupleStore.bind('hnit:stu1', 'hynu:stu2');

    const scheduleStore = useScheduleStore();
    vi.spyOn(scheduleStore, 'refreshPartner').mockResolvedValue();
    vi.spyOn(scheduleStore, 'refresh').mockResolvedValue();
    scheduleStore.loadForAccount();

    expect(scheduleStore.isCrossSchoolCouple).toBe(true);
    expect(scheduleStore.timeSlots.map((s) => s.section)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(scheduleStore.mergedCourses).toHaveLength(2);
    expect(scheduleStore.mergedCourses.every((c) => !c.isSharedWithPartner)).toBe(true);
  });

  it('projects cross-school partner courses into Way A virtual blocks and skips out-of-range late courses', () => {
    const hnitTerm: TermConfig = {
      termId: '2025-2026-2',
      name: '2025-2026-2',
      startDate: '2026-03-02',
      currentWeek: 1,
      totalWeeks: 20,
      mergeableSections: ['1-2', '3-4', '5-6', '7-8', '9-10'],
      timeSlots: [
        { section: 1, start: '08:30', end: '09:15', periodGroup: 1 },
        { section: 2, start: '09:20', end: '10:05', periodGroup: 1 },
        { section: 3, start: '10:25', end: '11:10', periodGroup: 2 },
        { section: 4, start: '11:15', end: '12:00', periodGroup: 2 },
        { section: 5, start: '14:00', end: '14:45', periodGroup: 3 },
        { section: 6, start: '14:50', end: '15:35', periodGroup: 3 },
        { section: 7, start: '15:55', end: '16:40', periodGroup: 4 },
        { section: 8, start: '16:45', end: '17:30', periodGroup: 4 },
        { section: 9, start: '19:00', end: '19:45', periodGroup: 5 },
        { section: 10, start: '19:50', end: '20:35', periodGroup: 5 },
      ],
    };
    const uscTerm: TermConfig = {
      termId: '2025-2026-2',
      name: '2025-2026-2',
      startDate: '2026-03-02',
      currentWeek: 1,
      totalWeeks: 20,
      mergeableSections: ['1-2', '3-4', '5-6', '7-8', '9-10'],
      timeSlots: [
        { section: 1, start: '08:00', end: '08:45', periodGroup: 1 },
        { section: 2, start: '08:55', end: '09:40', periodGroup: 1 },
        { section: 3, start: '10:00', end: '10:45', periodGroup: 2 },
        { section: 4, start: '10:55', end: '11:40', periodGroup: 2 },
        { section: 5, start: '15:00', end: '15:45', periodGroup: 3 },
        { section: 6, start: '15:55', end: '16:40', periodGroup: 3 },
        { section: 7, start: '17:00', end: '17:45', periodGroup: 4 },
        { section: 8, start: '17:55', end: '18:40', periodGroup: 4 },
        { section: 9, start: '21:20', end: '22:05', periodGroup: 5 },
        { section: 10, start: '22:15', end: '23:00', periodGroup: 5 },
      ],
    };

    seedScheduleCache(
      'hnit:stu1',
      JSON.stringify({
        data: makeSchedule(hnitTerm, [
          {
            id: 'p_mon_row3',
            termId: '2025-2026-2',
            name: '计算机网络',
            teacher: '李老师',
            location: 'D301',
            weekday: 1,
            sections: [5, 6], // 14:00-15:35 -> row 3 ([0.4, 0.6])
            weeks: [1],
          },
          {
            id: 'p_tue_row2',
            termId: '2025-2026-2',
            name: '大学物理',
            teacher: '王老师',
            location: 'B201',
            weekday: 2,
            sections: [3, 4], // 10:25-12:00 -> row 2 ([0.2, 0.4])
            weeks: [1],
          },
        ]),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );
    seedScheduleCache(
      'usc:stu2',
      JSON.stringify({
        data: makeSchedule(uscTerm, [
          {
            id: 's_mon_partial',
            termId: '2025-2026-2',
            name: '病理学',
            teacher: '赵老师',
            location: '医学楼202',
            weekday: 1,
            sections: [5, 6], // 15:00-16:40 -> overlaps row 3 & exposes upper half of row 4
            weeks: [1],
          },
          {
            id: 's_tue_covered',
            termId: '2025-2026-2',
            name: '微观经济学',
            teacher: '孙老师',
            location: '南华楼101',
            weekday: 2,
            sections: [3, 4], // 10:00-11:40 -> wholly within row 2 ([0.2, 0.4]) after clamping gap
            weeks: [1],
          },
          {
            id: 's_wed_early',
            termId: '2025-2026-2',
            name: '早读英文',
            teacher: '周老师',
            location: '外语楼',
            weekday: 3,
            sections: [1, 2], // 08:00-09:40 -> starts before 08:30 -> clamped topRatio === 0
            weeks: [1],
          },
          {
            id: 's_thu_late',
            termId: '2025-2026-2',
            name: '夜间讨论班',
            teacher: '吴老师',
            location: '线上',
            weekday: 4,
            sections: [9, 10], // 21:20-23:00 -> strictly after 20:35 -> omitted
            weeks: [1],
          },
        ]),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );

    const authStore = useAuthStore();
    authStore.accounts = [
      makeAccount('hnit:stu1', '我', '20230001'),
      makeAccount('usc:stu2', 'TA', '20230002'),
    ];
    authStore.activeAccountId = 'hnit:stu1';

    const coupleStore = useCoupleSpaceStore();
    coupleStore.bind('hnit:stu1', 'usc:stu2');

    const scheduleStore = useScheduleStore();
    vi.spyOn(scheduleStore, 'refreshPartner').mockResolvedValue();
    vi.spyOn(scheduleStore, 'refresh').mockResolvedValue();
    scheduleStore.loadForAccount();

    const blocks = placeWeekGridBlocks({
      courses: scheduleStore.weekCourses,
      visibleDayCount: 5,
      useLargeSection: true,
      largeSectionInfo: scheduleStore.largeSectionInfo,
      timeSlots: scheduleStore.timeSlots,
      partnerVirtualMode: scheduleStore.isCrossSchoolCouple,
      partnerTimeSlots: scheduleStore.partnerTimeSlots,
    });

    // Partial overlap on Monday: primary block gets overlapCount === 2 AND exposed virtual slice
    const monPrimary = blocks.find((b) => !b.virtualLayout && b.gridColumn === 2);
    expect(monPrimary?.overlapCount).toBe(2);
    expect(monPrimary?.courses.map((c) => c.name)).toEqual(['计算机网络', '病理学']);

    const monVirtual = blocks.find((b) => b.virtualLayout && b.gridColumn === 2);
    expect(monVirtual).toBeDefined();
    expect(monVirtual?.virtualLayout?.timeLabel).toBe('15:00–16:40');
    expect(monVirtual?.virtualLayout?.visibleTopRatio).toBeCloseTo(0.6, 4);
    expect(monVirtual?.virtualLayout?.visibleBottomRatio).toBeGreaterThan(0.6);
    expect(monVirtual?.virtualLayout?.clippedTop).toBe(true);

    // Complete occlusion on Tuesday: primary block gets overlapCount === 2 and no virtual block
    const tuePrimary = blocks.find((b) => !b.virtualLayout && b.gridColumn === 3);
    expect(tuePrimary?.overlapCount).toBe(2);
    expect(blocks.some((b) => b.virtualLayout && b.gridColumn === 3)).toBe(false);

    // Partially early on Wednesday: clamped topRatio === 0, bottomRatio > 0
    const wedVirtual = blocks.find((b) => b.virtualLayout && b.gridColumn === 4);
    expect(wedVirtual?.virtualLayout?.topRatio).toBe(0);
    expect(wedVirtual?.virtualLayout?.visibleTopRatio).toBe(0);
    expect(wedVirtual?.virtualLayout?.visibleBottomRatio).toBeGreaterThan(0);
    expect(wedVirtual?.virtualLayout?.clippedTop).toBe(true);

    // Out-of-range late course on Thursday: omitted completely
    expect(blocks.some((b) => b.gridColumn === 5)).toBe(false);
  });

  it('computes clock-based shared free ranges and filters short fragments under 30 minutes', () => {
    const primarySlots = [
      { section: 1, start: '08:30', end: '09:15', periodGroup: 1 },
      { section: 2, start: '09:20', end: '10:05', periodGroup: 1 },
      { section: 3, start: '10:25', end: '11:10', periodGroup: 2 },
      { section: 4, start: '11:15', end: '12:00', periodGroup: 2 },
      { section: 5, start: '14:00', end: '14:45', periodGroup: 3 },
      { section: 6, start: '14:50', end: '15:35', periodGroup: 3 },
    ];
    const partnerSlots = [
      { section: 1, start: '08:00', end: '08:45', periodGroup: 1 },
      { section: 2, start: '08:55', end: '09:40', periodGroup: 1 },
      { section: 5, start: '15:00', end: '15:45', periodGroup: 3 },
      { section: 6, start: '15:55', end: '16:40', periodGroup: 3 },
    ];

    const ranges = computeSharedFreeClockRanges(
      [
        {
          id: 'p1',
          termId: 't1',
          name: 'P1',
          teacher: '',
          location: '',
          weekday: 1,
          sections: [1, 2], // 08:30-10:05
          weeks: [1],
          tone: 'blue',
          ownerRole: 'primary',
        },
        {
          id: 's1',
          termId: 't1',
          name: 'S1',
          teacher: '',
          location: '',
          weekday: 1,
          sections: [1, 2], // 08:00-09:40
          weeks: [1],
          tone: 'couple',
          ownerRole: 'secondary',
        },
        {
          id: 'p2',
          termId: 't1',
          name: 'P2',
          teacher: '',
          location: '',
          weekday: 1,
          sections: [3, 4], // 10:25-12:00 (leaves 20m gap 10:05-10:25 -> dropped!)
          weeks: [1],
          tone: 'emerald',
          ownerRole: 'primary',
        },
        {
          id: 's2',
          termId: 't1',
          name: 'S2',
          teacher: '',
          location: '',
          weekday: 1,
          sections: [5, 6], // 15:00-16:40 (leaves 180m gap 12:00-15:00)
          weeks: [1],
          tone: 'couple',
          ownerRole: 'secondary',
        },
      ],
      primarySlots,
      partnerSlots,
      30
    );

    expect(ranges).toEqual([
      {
        startTime: '12:00',
        endTime: '15:00',
        durationMinutes: 180,
      },
    ]);
  });

  it('aligns Sunday courses by calendar date when primary is Monday-first and partner is Sunday-first', async () => {
    const mondayTerm = makeTerm('2025-2026-2', '2026-03-02');
    const sundayTerm: TermConfig = {
      ...makeTerm('2025-2026-2', '2026-03-01'),
      weekStartDay: 7,
    };

    seedScheduleCache(
      'hnit:stu1',
      JSON.stringify({
        data: makeSchedule(mondayTerm, [
          {
            id: 'p_mon_w1',
            termId: '2025-2026-2',
            name: '主账号周一',
            teacher: '',
            location: '',
            weekday: 1,
            sections: [1, 2],
            weeks: [1],
          },
        ]),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );
    seedScheduleCache(
      'usc:stu2',
      JSON.stringify({
        data: makeSchedule(sundayTerm, [
          {
            id: 's_mon_w1',
            termId: '2025-2026-2',
            name: '伴侣第一周周一(03-02)',
            teacher: '',
            location: '',
            weekday: 1,
            sections: [3, 4],
            weeks: [1],
          },
          {
            id: 's_sun_w1',
            termId: '2025-2026-2',
            name: '伴侣第一周周日(03-01)',
            teacher: '',
            location: '',
            weekday: 7,
            sections: [1, 2],
            weeks: [1],
          },
          {
            id: 's_sun_w2',
            termId: '2025-2026-2',
            name: '伴侣第二周周日(03-08)',
            teacher: '',
            location: '',
            weekday: 7,
            sections: [3, 4],
            weeks: [2],
          },
        ]),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );

    const authStore = useAuthStore();
    authStore.accounts = [
      makeAccount('hnit:stu1', '我', '20230001'),
      makeAccount('usc:stu2', 'TA', '20230002'),
    ];
    authStore.activeAccountId = 'hnit:stu1';

    const coupleStore = useCoupleSpaceStore();
    coupleStore.bind('hnit:stu1', 'usc:stu2');

    const scheduleStore = useScheduleStore();
    vi.spyOn(scheduleStore, 'refreshPartner').mockResolvedValue();
    vi.spyOn(scheduleStore, 'refresh').mockResolvedValue();
    scheduleStore.loadForAccount();

    scheduleStore.setWeek(1);
    expect(scheduleStore.weekCourses.map((c) => c.name)).toEqual([
      '主账号周一',
      '伴侣第一周周一(03-02)',
      '伴侣第二周周日(03-08)',
    ]);

    scheduleStore.setDate('2026-03-08');
    expect(scheduleStore.dayCourses.map((c) => c.name)).toEqual(['伴侣第二周周日(03-08)']);
    expect(scheduleStore.hasCourseOnDate('2026-03-08')).toBe(true);

    scheduleStore.setDate('2026-03-01');
    expect(scheduleStore.dayCourses.map((c) => c.name)).toEqual(['伴侣第一周周日(03-01)']);
    expect(scheduleStore.hasCourseOnDate('2026-03-01')).toBe(true);

    await nextTick();
    const snapshot = readAccountSection<ScheduleBootSnapshot | null>('hnit:stu1', 'bootSnapshot', null);
    expect(snapshot?.courses.find((c) => c.n === '伴侣第二周周日(03-08)')?.w).toEqual([1]);
    expect(snapshot?.courses.find((c) => c.n === '伴侣第一周周日(03-01)')?.w).toEqual([]);
    expect(snapshot?.courses.find((c) => c.n === '伴侣第一周周一(03-02)')?.w).toEqual([1]);
  });

  it('aligns Sunday courses by calendar date when primary is Sunday-first and partner is Monday-first', () => {
    const sundayTerm: TermConfig = {
      ...makeTerm('2025-2026-2', '2026-03-01'),
      weekStartDay: 7,
    };
    const mondayTerm = makeTerm('2025-2026-2', '2026-03-02');

    seedScheduleCache(
      'usc:stu1',
      JSON.stringify({
        data: makeSchedule(sundayTerm, []),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );
    seedScheduleCache(
      'hnit:stu2',
      JSON.stringify({
        data: makeSchedule(mondayTerm, [
          {
            id: 's_sun_w1',
            termId: '2025-2026-2',
            name: '周一制第一周周日(03-08)',
            teacher: '',
            location: '',
            weekday: 7,
            sections: [1, 2],
            weeks: [1],
          },
        ]),
        selectedTermId: '2025-2026-2',
        cachedAt: Date.now(),
      })
    );

    const authStore = useAuthStore();
    authStore.accounts = [
      makeAccount('usc:stu1', '我', '20230001'),
      makeAccount('hnit:stu2', 'TA', '20230002'),
    ];
    authStore.activeAccountId = 'usc:stu1';

    const coupleStore = useCoupleSpaceStore();
    coupleStore.bind('usc:stu1', 'hnit:stu2');

    const scheduleStore = useScheduleStore();
    vi.spyOn(scheduleStore, 'refreshPartner').mockResolvedValue();
    vi.spyOn(scheduleStore, 'refresh').mockResolvedValue();
    scheduleStore.loadForAccount();

    scheduleStore.setWeek(1);
    expect(scheduleStore.weekCourses.map((c) => c.name)).toEqual([]);

    scheduleStore.setWeek(2);
    expect(scheduleStore.weekCourses.map((c) => c.name)).toEqual(['周一制第一周周日(03-08)']);
  });

  it('deduplicates shared Sunday courses by actual calendar date across Sunday-first and Monday-first schedules', () => {
    const merged = mergeCoupleDisplayCourses(
      [
        {
          id: 'p_sun_w1',
          termId: 't1',
          name: '周末研讨',
          teacher: '张老师',
          location: 'A101',
          weekday: 7,
          sections: [1, 2],
          weeks: [1], // Monday-first W1 Sunday = 03-08
          tone: 'blue',
          ownerRole: 'primary',
        },
      ],
      [
        {
          id: 's_sun_w1_mismatch',
          termId: 't1',
          name: '周末研讨',
          teacher: '张老师',
          location: 'A101',
          weekday: 7,
          sections: [1, 2],
          weeks: [1], // Sunday-first W1 Sunday = 03-01 -> must NOT match
          tone: 'couple',
          ownerRole: 'secondary',
        },
        {
          id: 's_sun_w2_match',
          termId: 't1',
          name: '周末研讨',
          teacher: '张老师',
          location: 'A101',
          weekday: 7,
          sections: [1, 2],
          weeks: [2], // Sunday-first W2 Sunday = 03-08 -> matches primary W1 Sunday
          tone: 'couple',
          ownerRole: 'secondary',
        },
      ],
      0,
      false,
      true
    );

    expect(merged.primary).toHaveLength(1);
    expect(merged.primary[0].isSharedWithPartner).toBe(true);
    expect(merged.partner.map((c) => c.id)).toEqual(['s_sun_w1_mismatch']);
  });
});
