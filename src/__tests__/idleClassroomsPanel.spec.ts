import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as endpoints from '@/api/endpoints';
import type { ClassroomMetaResponse, IdleClassroomsResponse } from '@/api/types';
import IdleClassroomsPanel from '@/components/features/IdleClassroomsPanel.vue';
import { i18n } from '@/i18n';
import { useScheduleStore } from '@/stores/schedule';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushUi(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
    await nextTick();
  }
}

function makeMeta(campusId = ''): ClassroomMetaResponse {
  return {
    termId: '2026-2027-1',
    startDate: '2026-09-01',
    endDate: '2027-01-20',
    campuses: [
      { id: 'c1', name: '主校区' },
      { id: 'c2', name: '新校区' },
    ],
    buildings:
      campusId === 'c2'
        ? [{ id: 'b2', name: '新教楼' }]
        : [{ id: 'b1', name: '信息楼' }],
    timeSlots: Array.from({ length: 10 }, (_, idx) => ({
      section: idx + 1,
      start: `${String(8 + idx).padStart(2, '0')}:00`,
      end: `${String(8 + idx).padStart(2, '0')}:45`,
      periodGroup: Math.floor(idx / 2) + 1,
    })),
  };
}

function makeIdleResponse(
  roomNames: string[],
  startNode = '01',
  endNode = '02'
): IdleClassroomsResponse {
  return {
    date: '2026-12-01',
    startNode,
    endNode,
    items: roomNames.map((name) => ({ name, seatCount: '60' })),
  };
}

function selectDropdownOption(labelIncludes: string): void {
  const options = Array.from(
    document.body.querySelectorAll<HTMLButtonElement>('.dropdown-menu .dropdown-item')
  );
  const target = options.find((el) => el.textContent?.includes(labelIncludes));
  if (!target) {
    throw new Error(`Dropdown option matching "${labelIncludes}" not found`);
  }
  target.click();
}

describe('IdleClassroomsPanel loading indicator and stale-result guards', () => {
  let host: HTMLElement | null = null;
  let unmountApp: (() => void) | null = null;

  beforeEach(() => {
    setActivePinia(createPinia());
    const scheduleStore = useScheduleStore();
    scheduleStore.scheduleData = {
      currentTermId: '2026-2027-1',
      activeTermId: '2026-2027-1',
      terms: [
        {
          termId: '2026-2027-1',
          startDate: '2026-09-01',
          totalWeeks: 20,
          timeSlots: [],
          mergeableSections: [],
        },
      ],
      availableTerms: [{ termId: '2026-2027-1', name: '2026-2027-1' }],
      courses: [],
      unscheduledCourses: [],
    };
    vi.spyOn(endpoints, 'getTerms').mockResolvedValue({
      currentTermId: '2026-2027-1',
      terms: [{ termId: '2026-2027-1', name: '2026-2027-1' }],
    });
  });

  afterEach(() => {
    unmountApp?.();
    unmountApp = null;
    host?.remove();
    host = null;
    vi.restoreAllMocks();
    document.querySelectorAll('.dropdown-menu').forEach((el) => el.remove());
  });

  function mountPanel(): HTMLElement {
    host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp(IdleClassroomsPanel);
    app.use(i18n);
    app.mount(host);
    unmountApp = () => app.unmount();
    return host;
  }

  it('shows loading state and hides previous rooms immediately when changing endNode, then renders updated rooms', async () => {
    vi.spyOn(endpoints, 'getClassroomMeta').mockResolvedValue(makeMeta());
    const q1 = makeIdleResponse(['101', '102'], '01', '02');
    const q2Deferred = createDeferred<IdleClassroomsResponse>();
    vi.spyOn(endpoints, 'getIdleClassrooms')
      .mockResolvedValueOnce(q1)
      .mockReturnValueOnce(q2Deferred.promise);

    const el = mountPanel();
    await flushUi();

    expect(Array.from(el.querySelectorAll('.room-name')).map((n) => n.textContent)).toEqual([
      '101',
      '102',
    ]);
    expect(el.querySelector('.classrooms-sub-row')).not.toBeNull();
    expect(el.querySelector('.state-block .spinning')).toBeNull();

    const [, endNodeBtn] = Array.from(el.querySelectorAll<HTMLButtonElement>('.node-pair button'));
    endNodeBtn.click();
    await flushUi();
    selectDropdownOption('第4节');
    await flushUi();

    expect(el.querySelector('.state-block .spinning')).not.toBeNull();
    expect(el.querySelector('.rooms-matrix-wrap')).toBeNull();
    expect(el.querySelector('.classrooms-sub-row')).toBeNull();

    q2Deferred.resolve(makeIdleResponse(['201'], '01', '04'));
    await flushUi();

    expect(el.querySelector('.state-block .spinning')).toBeNull();
    expect(el.querySelector('.classrooms-sub-row')?.textContent).toContain('1');
    expect(Array.from(el.querySelectorAll('.room-name')).map((n) => n.textContent)).toEqual([
      '201',
    ]);
  });

  it('keeps loading state continuously when changing campus across fetchMeta -> handleQuery gap', async () => {
    const meta2Deferred = createDeferred<ClassroomMetaResponse>();
    vi.spyOn(endpoints, 'getClassroomMeta')
      .mockResolvedValueOnce(makeMeta(''))
      .mockReturnValueOnce(meta2Deferred.promise);

    const q1 = makeIdleResponse(['101', '102'], '01', '02');
    const q2Deferred = createDeferred<IdleClassroomsResponse>();
    vi.spyOn(endpoints, 'getIdleClassrooms')
      .mockResolvedValueOnce(q1)
      .mockReturnValueOnce(q2Deferred.promise);

    const el = mountPanel();
    await flushUi();

    const campusBtn = el.querySelector<HTMLButtonElement>('.classrooms-filter-row button');
    expect(campusBtn).not.toBeNull();
    campusBtn!.click();
    await flushUi();
    selectDropdownOption('新校区');
    await flushUi();

    expect(el.querySelector('.state-block .spinning')).not.toBeNull();
    expect(el.querySelector('.rooms-matrix-wrap')).toBeNull();

    // Even right after fetchMeta resolves and before handleQuery starts/resolves, stale rooms must stay hidden.
    meta2Deferred.resolve(makeMeta('c2'));
    await Promise.resolve();
    await nextTick();

    expect(el.querySelector('.state-block .spinning')).not.toBeNull();
    expect(el.querySelector('.rooms-matrix-wrap')).toBeNull();
    expect(el.querySelector('.classrooms-sub-row')).toBeNull();

    q2Deferred.resolve(makeIdleResponse(['新301'], '01', '02'));
    await flushUi();

    expect(el.querySelector('.state-block .spinning')).toBeNull();
    expect(Array.from(el.querySelectorAll('.room-name')).map((n) => n.textContent)).toEqual([
      '新301',
    ]);
  });

  it('clears loading, rolls back endNode, and restores previous rooms when a subsequent query fails', async () => {
    vi.spyOn(endpoints, 'getClassroomMeta').mockResolvedValue(makeMeta());
    const q1 = makeIdleResponse(['101', '102'], '01', '02');
    const q2Deferred = createDeferred<IdleClassroomsResponse>();
    vi.spyOn(endpoints, 'getIdleClassrooms')
      .mockResolvedValueOnce(q1)
      .mockReturnValueOnce(q2Deferred.promise);

    const el = mountPanel();
    await flushUi();

    const [, endNodeBtn] = Array.from(el.querySelectorAll<HTMLButtonElement>('.node-pair button'));
    expect(endNodeBtn.textContent).toContain('第2节');

    endNodeBtn.click();
    await flushUi();
    selectDropdownOption('第6节');
    await flushUi();

    expect(el.querySelector('.state-block .spinning')).not.toBeNull();
    expect(endNodeBtn.textContent).toContain('第6节');

    q2Deferred.reject(new Error('network timeout'));
    await flushUi();

    expect(el.querySelector('.state-block .spinning')).toBeNull();
    expect(endNodeBtn.textContent).toContain('第2节');
    expect(Array.from(el.querySelectorAll('.room-name')).map((n) => n.textContent)).toEqual([
      '101',
      '102',
    ]);
  });

  it('ignores out-of-order earlier responses and keeps loading until the latest node query settles', async () => {
    vi.spyOn(endpoints, 'getClassroomMeta').mockResolvedValue(makeMeta());
    const q1 = makeIdleResponse(['101'], '01', '02');
    const q2Deferred = createDeferred<IdleClassroomsResponse>();
    const q3Deferred = createDeferred<IdleClassroomsResponse>();
    vi.spyOn(endpoints, 'getIdleClassrooms')
      .mockResolvedValueOnce(q1)
      .mockReturnValueOnce(q2Deferred.promise)
      .mockReturnValueOnce(q3Deferred.promise);

    const el = mountPanel();
    await flushUi();

    const [, endNodeBtn] = Array.from(el.querySelectorAll<HTMLButtonElement>('.node-pair button'));

    endNodeBtn.click();
    await flushUi();
    selectDropdownOption('第4节');
    await flushUi();

    endNodeBtn.click();
    await flushUi();
    selectDropdownOption('第8节');
    await flushUi();

    // Resolving the stale first node-change request must neither stop loading nor render stale data.
    q2Deferred.resolve(makeIdleResponse(['旧301'], '01', '04'));
    await flushUi();

    expect(el.querySelector('.state-block .spinning')).not.toBeNull();
    expect(el.querySelector('.rooms-matrix-wrap')).toBeNull();

    q3Deferred.resolve(makeIdleResponse(['新401'], '01', '08'));
    await flushUi();

    expect(el.querySelector('.state-block .spinning')).toBeNull();
    expect(Array.from(el.querySelectorAll('.room-name')).map((n) => n.textContent)).toEqual([
      '新401',
    ]);
  });

  it('sorts classroom names naturally while placing symbol-leading and empty names at the end', async () => {
    vi.spyOn(endpoints, 'getClassroomMeta').mockResolvedValue(makeMeta());
    vi.spyOn(endpoints, 'getIdleClassrooms').mockResolvedValue(
      makeIdleResponse(['(临时)101', '#301', '【专用】201', '1002', '201', '信息101', 'A101', ''])
    );

    const el = mountPanel();
    await flushUi();

    const names = Array.from(el.querySelectorAll('.room-name')).map((n) => n.textContent);
    const collator = new Intl.Collator('zh-CN', { numeric: true });
    const expectedNormal = ['201', '1002', '信息101', 'A101'].sort(collator.compare);
    const expectedSymbols = ['#301', '(临时)101', '【专用】201'].sort(collator.compare);

    expect(names).toEqual([...expectedNormal, ...expectedSymbols, '-']);
  });
});
