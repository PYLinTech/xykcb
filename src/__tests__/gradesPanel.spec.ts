import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as endpoints from '@/api/endpoints';
import type { GradeItem, GradesResponse } from '@/api/types';
import GradesPanel from '@/components/features/GradesPanel.vue';
import { i18n } from '@/i18n';

async function flushUi(): Promise<void> {
  await Promise.resolve();
  await nextTick();
  await Promise.resolve();
  await nextTick();
}

function makeManyNatureGrades(): GradesResponse {
  const natures = [
    { name: '公共必修课', count: 4, failCount: 1 },
    { name: '专业必修课', count: 3, failCount: 2 },
    { name: '专业限选课', count: 2, failCount: 0 },
    { name: '公共选修课', count: 2, failCount: 1 },
    { name: '实验课程', count: 1, failCount: 0 },
    { name: '专业基础课', count: 1, failCount: 0 },
    { name: '课程设计', count: 1, failCount: 0 },
    { name: '专业必选课', count: 1, failCount: 0 },
    { name: '专业任选课', count: 1, failCount: 0 },
    { name: '实践教学环节', count: 1, failCount: 0 },
  ];

  const items: GradeItem[] = [];
  let seq = 1;
  for (const nat of natures) {
    for (let i = 0; i < nat.count; i++) {
      const fail = i < nat.failCount;
      items.push({
        courseCode: `C${String(seq).padStart(3, '0')}`,
        courseName: `${nat.name}课程${i + 1}`,
        termId: '2025-2026-1',
        credit: '2',
        score: fail ? '52' : '86',
        gpa: fail ? '0' : '3.6',
        courseNature: nat.name,
        passStatus: fail ? '不及格' : '及格',
      });
      seq++;
    }
  }

  return {
    termId: '',
    mode: 'best',
    studentId: '230001',
    name: '测试学生',
    avgGpa: '3.2',
    avgScore: '81',
    totalCredits: '34',
    terms: [{ termId: '2025-2026-1', name: '2025-2026-1' }],
    items,
  };
}

function makeSingleNatureGrades(): GradesResponse {
  return {
    termId: '2025-2026-2',
    mode: 'best',
    studentId: '230001',
    name: '测试学生',
    avgGpa: '4.0',
    avgScore: '92',
    totalCredits: '4',
    terms: [{ termId: '2025-2026-2', name: '2025-2026-2' }],
    items: [
      {
        courseCode: 'CS101',
        courseName: '数据结构',
        termId: '2025-2026-2',
        credit: '4',
        score: '92',
        gpa: '4.0',
        courseNature: '专业必修课',
        passStatus: '及格',
      },
    ],
  };
}

describe('GradesPanel single-row filter and search bar', () => {
  let host: HTMLElement | null = null;
  let unmountApp: (() => void) | null = null;

  beforeEach(() => {
    setActivePinia(createPinia());
  });

  afterEach(() => {
    unmountApp?.();
    unmountApp = null;
    host?.remove();
    host = null;
    vi.restoreAllMocks();
    document.querySelectorAll('.dropdown-menu').forEach((el) => el.remove());
  });

  it('renders unified filter dropdown + search bar without fail pill or reset button, supporting nature, fail, and search', async () => {
    vi.spyOn(endpoints, 'getGrades').mockResolvedValue(makeManyNatureGrades());

    host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp(GradesPanel);
    app.use(i18n);
    app.mount(host);
    unmountApp = () => app.unmount();

    await flushUi();

    expect(host.querySelector('.grades-fail-btn')).toBeNull();
    expect(host.querySelector('.filter-reset-btn')).toBeNull();
    expect(host.querySelectorAll('.grade-row')).toHaveLength(17);

    const filterStrip = host.querySelector('.grades-filter-strip');
    expect(filterStrip?.querySelector('.grades-filter-btn')).not.toBeNull();
    expect(filterStrip?.querySelector('.grades-filter-search')).not.toBeNull();

    const filterBtn = host.querySelector('.grades-filter-btn') as HTMLButtonElement;
    expect(filterBtn.textContent).toContain('筛选: 全部');

    filterBtn.click();
    await flushUi();

    const options = Array.from(document.body.querySelectorAll('.dropdown-menu .dropdown-item'));
    expect(options).toHaveLength(12); // 全部 + 10 sorted natures + 不及格
    expect(options[0].textContent).toContain('全部');
    expect(options[0].textContent).toContain('17');
    expect(options[1].textContent).toContain('公共必修课');
    expect(options[1].textContent).toContain('4');
    expect(options[2].textContent).toContain('专业必修课');
    expect(options[2].textContent).toContain('3');
    expect(options[11].textContent).toContain('不及格');
    expect(options[11].textContent).toContain('4');

    (options[2] as HTMLButtonElement).click();
    await flushUi();
    expect(host.querySelectorAll('.grade-row')).toHaveLength(3);
    expect(filterBtn.textContent).toContain('专业必修课');
    expect(filterBtn.textContent).toContain('3');

    const searchInput = host.querySelector('.grades-filter-search input') as HTMLInputElement;
    searchInput.value = '课程2';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushUi();
    expect(host.querySelectorAll('.grade-row')).toHaveLength(1);

    searchInput.value = '';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushUi();

    filterBtn.click();
    await flushUi();
    const reopenedOptions = Array.from(
      document.body.querySelectorAll('.dropdown-menu .dropdown-item')
    );
    (reopenedOptions[11] as HTMLButtonElement).click();
    await flushUi();
    expect(host.querySelectorAll('.grade-row')).toHaveLength(4);
    expect(filterBtn.textContent).toContain('不及格');
    expect(filterBtn.textContent).toContain('4');

    filterBtn.click();
    await flushUi();
    (document.body.querySelectorAll('.dropdown-menu .dropdown-item')[0] as HTMLButtonElement).click();
    await flushUi();
    expect(host.querySelectorAll('.grade-row')).toHaveLength(17);
  });

  it('always displays the filter dropdown even when only a single nature and zero fails exist', async () => {
    vi.spyOn(endpoints, 'getGrades').mockResolvedValue(makeSingleNatureGrades());

    host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp(GradesPanel);
    app.use(i18n);
    app.mount(host);
    unmountApp = () => app.unmount();

    await flushUi();

    const filterBtn = host.querySelector('.grades-filter-btn') as HTMLButtonElement | null;
    expect(filterBtn).not.toBeNull();
    expect(filterBtn?.textContent).toContain('筛选: 全部');
    expect(host.querySelector('.grades-filter-search')).not.toBeNull();
  });
});
