import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as endpoints from '@/api/endpoints';
import AcademicWarningsPanel from '@/components/features/AcademicWarningsPanel.vue';
import ExamsPanel from '@/components/features/ExamsPanel.vue';
import GradesPanel from '@/components/features/GradesPanel.vue';
import TrainingPlanPanel from '@/components/features/TrainingPlanPanel.vue';
import { i18n } from '@/i18n';
import { useAuthStore } from '@/stores/auth';
import { useScheduleStore } from '@/stores/schedule';
import {
  compareSemesterKeys,
  displayStatusChip,
  formatSemesterLabel,
  normalizeSemesterKey,
  parseSemesterNums,
} from '@/utils/trainingPlanFormat';

async function flushUi(): Promise<void> {
  await Promise.resolve();
  await nextTick();
  await Promise.resolve();
  await nextTick();
}

describe('trainingPlanFormat helpers & feature panel defaults', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    i18n.global.locale.value = 'zh-cn';
    const authStore = useAuthStore();
    authStore.schools = [
      {
        id: 'hnit',
        name: { 'zh-cn': '湖南工学院', en: 'HNIT' },
        loginType: 'password',
        requiresCaptcha: false,
        capabilities: ['grades', 'training_plan', 'exams', 'academic_warnings'],
      },
    ];
    authStore.accounts = [
      {
        id: 'hnit:230001',
        school: 'hnit',
        account: '230001',
        sessionToken: 'tok_1',
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        encryptedCredential: 'cred',
        user: null,
        lastActiveAt: Date.now(),
      },
    ];
    authStore.activeAccountId = 'hnit:230001';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('normalizes, formats, and sorts semester lists naturally while hiding bare boolean chips', () => {
    expect(parseSemesterNums('2,1,3,4')).toEqual([1, 2, 3, 4]);
    expect(parseSemesterNums('2026-2027-1')).toBeNull();
    expect(normalizeSemesterKey('2, 1, 3, 4')).toBe('1,2,3,4');
    expect(formatSemesterLabel('1', (range) => `第 ${range} 学期`)).toBe('第 1 学期');
    expect(formatSemesterLabel('2,1,3,4', (range) => `第 ${range} 学期`)).toBe('第 1-4 学期');
    expect(formatSemesterLabel('2026-2027-1', (range) => `第 ${range} 学期`)).toBe('2026-2027-1');

    const keys = ['2', '2,1,3,4', '1', '', '1,2', '2026-2027-1'];
    keys.sort(compareSemesterKeys);
    expect(keys).toEqual(['1', '1,2', '2,1,3,4', '2', '2026-2027-1', '']);

    expect(displayStatusChip({ whetherToTest: '是' })).toBe('');
    expect(displayStatusChip({ whetherToTest: '否' })).toBe('');
    expect(displayStatusChip({ whetherToTest: '已完成' })).toBe('已完成');
    expect(displayStatusChip({ whetherToTest: '必修', courseAttr: '必修' })).toBe('');
  });

  it('defaults GradesPanel to All Terms + Best Grades and omits student grade chip', async () => {
    const gradesSpy = vi.spyOn(endpoints, 'getGrades').mockResolvedValue({
      termId: '',
      mode: 'best',
      studentId: '230001',
      name: '罗振宇',
      avgGpa: '3.8',
      avgScore: '89',
      totalCredits: '40',
      terms: [{ termId: '2026-2027-1', name: '2026-2027-1' }],
      items: [
        {
          courseCode: 'CS101',
          courseName: '数据结构',
          credit: '4',
          score: '92',
          gpa: '4.2',
        },
      ],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp(GradesPanel);
    app.use(i18n);
    app.mount(host);
    await flushUi();

    expect(gradesSpy).toHaveBeenCalledWith({
      termId: undefined,
      mode: 'best',
      refresh: false,
    });
    expect(host.querySelector('.student-grade-chip')).toBeNull();
    app.unmount();
  });

  it('defaults TrainingPlanPanel directly to ordered semester groups without flat button and separates search row', async () => {
    vi.spyOn(endpoints, 'getTrainingPlan').mockResolvedValue({
      source: 'guidance',
      items: [
        {
          courseCode: 'C2',
          courseName: '大学物理',
          credit: '3',
          openSemester: '2',
          courseAttr: '必修',
          whetherToTest: '是',
        },
        {
          courseCode: 'C14',
          courseName: '体育',
          credit: '1',
          openSemester: '2,1,3,4',
          courseAttr: '选修',
          whetherToTest: '是',
        },
        {
          courseCode: 'C1',
          courseName: '高等数学',
          credit: '4.5',
          openSemester: '1',
          courseAttr: '必修',
          whetherToTest: '是',
        },
        {
          courseCode: 'C12',
          courseName: '大学英语',
          credit: '2',
          openSemester: '1,2',
          courseAttr: '必修',
          whetherToTest: '否',
        },
      ],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp(TrainingPlanPanel);
    app.use(i18n);
    app.mount(host);
    await flushUi();

    expect(host.querySelector('.plan-toolbar-row button[aria-haspopup="listbox"]')).toBeNull();

    const groupTexts = Array.from(host.querySelectorAll('.group-switcher .group-chip')).map((el) =>
      el.textContent?.trim()
    );
    expect(groupTexts).toEqual(['按学期', '按属性']);

    const headerButtons = Array.from(host.querySelectorAll('.plan-group-header'));
    expect(headerButtons.length).toBe(4);
    expect(headerButtons.every((el) => el.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(host.querySelectorAll('.plan-row')).toHaveLength(0);

    const headers = Array.from(host.querySelectorAll('.plan-group-header .group-header-left')).map(
      (el) => el.textContent?.trim()
    );
    expect(headers).toEqual(['第 1 学期', '第 1-2 学期', '第 1-4 学期', '第 2 学期']);

    (headerButtons[0] as HTMLButtonElement).click();
    await flushUi();
    expect(headerButtons[0].getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelectorAll('.plan-row').length).toBeGreaterThanOrEqual(1);
    const chips = Array.from(host.querySelectorAll('.plan-chip')).map((el) =>
      el.textContent?.trim()
    );
    expect(chips).not.toContain('是');
    expect(chips).not.toContain('否');

    const attrChip = Array.from(host.querySelectorAll('.group-switcher .group-chip')).find(
      (el) => el.textContent?.trim() === '按属性'
    ) as HTMLButtonElement | undefined;
    expect(attrChip).toBeDefined();
    attrChip!.click();
    await flushUi();

    const attrHeaders = Array.from(host.querySelectorAll('.plan-group-header'));
    expect(
      Array.from(host.querySelectorAll('.plan-group-header .group-header-left')).map((el) =>
        el.textContent?.trim()
      )
    ).toEqual(['必修', '选修']);
    expect(attrHeaders.every((el) => el.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(host.querySelectorAll('.plan-row')).toHaveLength(0);

    (attrHeaders[0] as HTMLButtonElement).click();
    await flushUi();
    expect(attrHeaders[0].getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelectorAll('.plan-row')).toHaveLength(3);

    expect(host.querySelector('.plan-toolbar-row .toolbar-refresh')).not.toBeNull();
    expect(host.querySelector('.plan-toolbar-row .toolbar-search')).toBeNull();
    expect(host.querySelector('.plan-search-row .toolbar-search')).not.toBeNull();
    app.unmount();
  });

  it('defaults ExamsPanel to currentTermId even when scheduleStore.selectedTermId points to a past term', async () => {
    const scheduleStore = useScheduleStore();
    scheduleStore.scheduleData = {
      currentTermId: '2026-2027-1',
      activeTermId: '2026-2027-1',
      availableTerms: [
        { termId: '2026-2027-1', name: '2026-2027-1' },
        { termId: '2025-2026-2', name: '2025-2026-2' },
      ],
      terms: [
        { termId: '2026-2027-1', startDate: '2026-09-07', totalWeeks: 20, timeSlots: [], mergeableSections: [] },
        { termId: '2025-2026-2', startDate: '2026-03-02', totalWeeks: 20, timeSlots: [], mergeableSections: [] },
      ],
      courses: [],
      unscheduledCourses: [],
    };
    scheduleStore.selectedTermId = '2025-2026-2';

    const examsSpy = vi.spyOn(endpoints, 'getExams').mockResolvedValue({
      termId: '2026-2027-1',
      items: [],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp(ExamsPanel);
    app.use(i18n);
    app.mount(host);
    await flushUi();

    expect(examsSpy).toHaveBeenCalledWith({
      termId: '2026-2027-1',
      refresh: false,
    });
    expect(host.querySelector('.exams-toolbar-row .pill-btn')?.textContent).toContain('2026-2027-1');
    app.unmount();
  });

  it('shows term dropdown only in execution mode on TrainingPlanPanel and queries selected termId', async () => {
    const scheduleStore = useScheduleStore();
    scheduleStore.scheduleData = {
      currentTermId: '2026-2027-1',
      activeTermId: '2026-2027-1',
      availableTerms: [
        { termId: '2026-2027-1', name: '2026-2027-1' },
        { termId: '2025-2026-2', name: '2025-2026-2' },
      ],
      terms: [
        { termId: '2026-2027-1', startDate: '2026-09-07', totalWeeks: 20, timeSlots: [], mergeableSections: [] },
        { termId: '2025-2026-2', startDate: '2026-03-02', totalWeeks: 20, timeSlots: [], mergeableSections: [] },
      ],
      courses: [],
      unscheduledCourses: [],
    };
    scheduleStore.selectedTermId = '2025-2026-2';

    const planSpy = vi.spyOn(endpoints, 'getTrainingPlan').mockImplementation(async (params) => ({
      source: params?.source || 'guidance',
      termId: params?.termId,
      items: [
        {
          courseCode: params?.termId === '2025-2026-2' ? 'NET201' : 'AI101',
          courseName: params?.termId === '2025-2026-2' ? '计算机网络' : '人工智能',
          openSemester: params?.termId || '1',
          courseAttr: '必修',
          courseSystem: '专业课程',
          credit: '3',
          totalHours: '48',
        },
      ],
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp(TrainingPlanPanel);
    app.use(i18n);
    app.mount(host);
    await flushUi();

    expect(host.querySelector('button[aria-haspopup="listbox"]')).toBeNull();
    expect(planSpy).toHaveBeenCalledWith({
      source: 'guidance',
      termId: undefined,
      refresh: false,
    });
    expect(
      Array.from(host.querySelectorAll('.group-switcher .group-chip')).map((el) =>
        el.textContent?.trim()
      )
    ).toEqual(['按学期', '按属性']);

    const execBtn = Array.from(host.querySelectorAll('.m3-seg-item')).find((b) =>
      b.textContent?.includes('执行计划')
    ) as HTMLButtonElement | undefined;
    expect(execBtn).toBeDefined();
    execBtn!.click();
    await flushUi();

    expect(planSpy).toHaveBeenCalledWith({
      source: 'execution',
      termId: '2026-2027-1',
      refresh: false,
    });
    expect(
      Array.from(host.querySelectorAll('.group-switcher .group-chip')).map((el) =>
        el.textContent?.trim()
      )
    ).toEqual(['按属性', '按体系']);

    const termBtn = host.querySelector('.plan-toolbar-row button[aria-haspopup="listbox"]') as
      | HTMLButtonElement
      | null;
    expect(termBtn?.textContent).toContain('2026-2027-1');

    termBtn!.click();
    await flushUi();

    const opt2 = Array.from(document.body.querySelectorAll('.dropdown-menu .dropdown-item')).find(
      (el) => el.textContent?.includes('2025-2026-2')
    ) as HTMLButtonElement | undefined;
    expect(opt2).toBeDefined();
    opt2!.click();
    await flushUi();

    expect(planSpy).toHaveBeenLastCalledWith({
      source: 'execution',
      termId: '2025-2026-2',
      refresh: false,
    });
    const execHeader = host.querySelector('.plan-group-header') as HTMLButtonElement | null;
    expect(execHeader?.querySelector('.group-header-left')?.textContent?.trim()).toBe('必修');
    execHeader!.click();
    await flushUi();
    expect(host.textContent).toContain('计算机网络');
    app.unmount();
  });

  it('renders AcademicWarningsPanel warning rows without count summary text', async () => {
    vi.spyOn(endpoints, 'getAcademicWarnings').mockResolvedValue({
      currentTermId: '2026-2027-1',
      items: [
        {
          id: 'w1',
          termId: '2025-2026-2',
          warningName: '学业警示一级',
          resultName: '待处理',
        },
        {
          id: 'w2',
          termId: '2026-2027-1',
          warningName: '学分提示',
          resultName: '已关注',
        },
      ],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp(AcademicWarningsPanel);
    app.use(i18n);
    app.mount(host);
    await flushUi();

    expect(host.querySelectorAll('.warning-row')).toHaveLength(2);
    expect(host.querySelector('.warnings-summary')).toBeNull();
    expect(host.textContent).not.toContain('条预警记录');
    app.unmount();
  });

  it('keeps fixed collapsible group modes per source even when only a single attr and system exist', async () => {
    vi.spyOn(endpoints, 'getTrainingPlan').mockImplementation(async (params) => ({
      source: params?.source || 'guidance',
      termId: params?.termId,
      items: [
        {
          courseCode: 'S1',
          courseName: '软件工程',
          credit: '3',
          openSemester: '5',
          courseAttr: '必修',
          courseSystem: '专业课程',
        },
        {
          courseCode: 'S2',
          courseName: '编译原理',
          credit: '3.5',
          openSemester: '5',
          courseAttr: '必修',
          courseSystem: '专业课程',
        },
      ],
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp(TrainingPlanPanel);
    app.use(i18n);
    app.mount(host);
    await flushUi();

    const guidanceChips = Array.from(host.querySelectorAll('.group-switcher .group-chip'));
    expect(guidanceChips.map((el) => el.textContent?.trim())).toEqual(['按学期', '按属性']);

    const semHeaders = Array.from(host.querySelectorAll('.plan-group-header'));
    expect(semHeaders).toHaveLength(1);
    expect(semHeaders[0].querySelector('.group-header-left')?.textContent?.trim()).toBe('第 5 学期');
    expect(semHeaders[0].getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelectorAll('.plan-row')).toHaveLength(0);

    (guidanceChips[1] as HTMLButtonElement).click();
    await flushUi();

    const guidanceAttrHeaders = Array.from(host.querySelectorAll('.plan-group-header'));
    expect(guidanceAttrHeaders).toHaveLength(1);
    expect(guidanceAttrHeaders[0].querySelector('.group-header-left')?.textContent?.trim()).toBe('必修');
    expect(guidanceAttrHeaders[0].getAttribute('aria-expanded')).toBe('false');

    const execBtn = Array.from(host.querySelectorAll('.m3-seg-item')).find((b) =>
      b.textContent?.includes('执行计划')
    ) as HTMLButtonElement | undefined;
    expect(execBtn).toBeDefined();
    execBtn!.click();
    await flushUi();

    const execChips = Array.from(host.querySelectorAll('.group-switcher .group-chip'));
    expect(execChips.map((el) => el.textContent?.trim())).toEqual(['按属性', '按体系']);

    const execAttrHeaders = Array.from(host.querySelectorAll('.plan-group-header'));
    expect(execAttrHeaders).toHaveLength(1);
    expect(execAttrHeaders[0].querySelector('.group-header-left')?.textContent?.trim()).toBe('必修');
    expect(execAttrHeaders[0].getAttribute('aria-expanded')).toBe('false');

    (execChips[1] as HTMLButtonElement).click();
    await flushUi();

    const sysHeaders = Array.from(host.querySelectorAll('.plan-group-header'));
    expect(sysHeaders).toHaveLength(1);
    expect(sysHeaders[0].querySelector('.group-header-left')?.textContent?.trim()).toBe('专业课程');
    expect(sysHeaders[0].getAttribute('aria-expanded')).toBe('false');
    app.unmount();
  });

  it('auto-expands matching groups while searching and restores collapsed state when cleared', async () => {
    vi.spyOn(endpoints, 'getTrainingPlan').mockResolvedValue({
      source: 'guidance',
      items: [
        {
          courseCode: 'S1',
          courseName: '软件工程',
          credit: '3',
          openSemester: '5',
          courseAttr: '必修',
          courseSystem: '专业课程',
        },
        {
          courseCode: 'S2',
          courseName: '编译原理',
          credit: '3.5',
          openSemester: '6',
          courseAttr: '选修',
          courseSystem: '专业课程',
        },
      ],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp(TrainingPlanPanel);
    app.use(i18n);
    app.mount(host);
    await flushUi();

    const initialHeaders = Array.from(host.querySelectorAll('.plan-group-header'));
    expect(initialHeaders).toHaveLength(2);
    expect(initialHeaders.every((el) => el.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(host.querySelectorAll('.plan-row')).toHaveLength(0);

    const searchInput = host.querySelector('.feat-search-input') as HTMLInputElement;
    expect(searchInput).toBeTruthy();
    searchInput.value = '编译';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushUi();

    const expandedHeaders = Array.from(host.querySelectorAll('.plan-group-header'));
    expect(expandedHeaders).toHaveLength(1);
    expect(expandedHeaders[0].getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelectorAll('.plan-row')).toHaveLength(1);
    expect(host.querySelector('.plan-row')?.textContent).toContain('编译原理');

    const clearBtn = host.querySelector('.feat-search-clear') as HTMLButtonElement;
    expect(clearBtn).toBeTruthy();
    clearBtn.click();
    await flushUi();

    const restoredHeaders = Array.from(host.querySelectorAll('.plan-group-header'));
    expect(restoredHeaders).toHaveLength(2);
    expect(restoredHeaders.every((el) => el.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(host.querySelectorAll('.plan-row')).toHaveLength(0);
    app.unmount();
  });
});
