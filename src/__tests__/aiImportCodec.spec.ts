import fs from 'node:fs';
import path from 'node:path';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  AI_IMPORT_SCHEMA,
  AI_IMPORT_SPEC_URL_EN,
  AI_IMPORT_SPEC_URL_ZH,
  buildAiImportPrompt,
  extractJsonText,
  getAiImportSpecUrl,
  parseAiImportJson,
  resolveAiImportLang,
} from '@/domain/aiImportCodec';
import { readAccountSection } from '@/platform/localDataStore';
import { createImportedLocalAccountSession, createLocalAccountSession } from '@/stores/accountSession';
import { isLocalAccount, useAuthStore } from '@/stores/auth';
import { useCustomCoursesStore } from '@/stores/customCourses';
import { useScheduleStore } from '@/stores/schedule';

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
  });
}

describe('aiImportCodec', () => {
  beforeEach(() => {
    ensureLocalStorageMock();
    window.localStorage.clear();
    setActivePinia(createPinia());
  });

  it('builds minimal prompt with hardcoded spec urls', () => {
    expect(buildAiImportPrompt('zh-cn')).toBe(
      `请阅读该提示词并执行：${AI_IMPORT_SPEC_URL_ZH}`
    );
    expect(AI_IMPORT_SPEC_URL_ZH).toBe('https://xykcb.pylin.cn/ai-import/prompt.md');
    expect(AI_IMPORT_SPEC_URL_EN).toBe('https://xykcb.pylin.cn/ai-import/prompt-en.md');
  });

  it('extracts JSON from markdown code fences, preferring explicit json fences over earlier code blocks', () => {
    const raw = [
      '以下是整理好的课表 JSON：',
      '```json',
      '{"hello": "world"}',
      '```',
      '请粘贴导入。',
    ].join('\n');
    expect(extractJsonText(raw)).toBe('{"hello": "world"}');

    const multiFence = [
      '先运行脚本检查：',
      '```python',
      'print("ok")',
      '```',
      '输出结果：',
      '```json',
      '{"schema": "xykcb.local-account.v1"}',
      '```',
    ].join('\n');
    expect(extractJsonText(multiFence)).toBe('{"schema": "xykcb.local-account.v1"}');
  });

  it('parses valid multi-term JSON and fills optional technical fields', () => {
    const payload = {
      schema: AI_IMPORT_SCHEMA,
      account: {
        name: '  张同学  ',
      },
      terms: [
        {
          name: '2025-2026学年第一学期',
          startDate: '2025-09-01', // Monday
          totalWeeks: 20,
          timeSlots: [
            { section: 2, start: '08:55', end: '09:40' },
            { section: 1, start: '08:00', end: '08:45' },
          ],
          courses: [
            {
              name: '线性代数',
              weekday: 2,
              sections: [2, 1, 1],
              weeks: [3, 1, 5],
            },
          ],
        },
        {
          termId: '2025-2026-2',
          name: '2025-2026学年第二学期',
          startDate: '2026-03-02', // Monday
          totalWeeks: 18,
          timeSlots: [
            { section: 1, start: '08:00', end: '08:45', periodGroup: 1 },
            { section: 2, start: '08:55', end: '09:40', periodGroup: 1 },
          ],
          courses: [
            {
              name: '高等数学',
              teacher: '李老师',
              location: '一教302',
              weekday: 1,
              sections: [1, 2],
              weeks: [1, 2, 3, 4],
            },
          ],
        },
      ],
    };

    const res = parseAiImportJson(
      '```json\n' + JSON.stringify(payload) + '\n```'
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.name).toBe('张同学');
    expect(res.data.note).toBe('');
    expect(res.data.terms).toHaveLength(2);
    expect(res.data.terms[0]!.termId).toBe('2025-2026学年第一学期');
    expect(res.data.terms[0]!.timeSlots).toEqual([
      { section: 1, start: '08:00', end: '08:45', periodGroup: 1 },
      { section: 2, start: '08:55', end: '09:40', periodGroup: 1 },
    ]);
    expect(res.data.terms[0]!.mergeableSections).toEqual(['1-2']);
    expect(res.data.courses).toHaveLength(2);
    expect(res.data.courses[0]).toEqual({
      termId: '2025-2026学年第一学期',
      name: '线性代数',
      teacher: '',
      location: '',
      weekday: 2,
      sections: [1, 2],
      weeks: [1, 3, 5],
    });
  });

  it('strips UTF-8 BOM and normalizes single-digit hour times', () => {
    const raw =
      '\uFEFF' +
      JSON.stringify({
        schema: AI_IMPORT_SCHEMA,
        account: { name: '测试用户' },
        terms: [
          {
            termId: 't1',
            name: '2025-2026学年第二学期',
            startDate: '2026-03-02',
            totalWeeks: 20,
            timeSlots: [
              { section: 1, start: '8:00', end: '8:45' },
              { section: 2, start: '8:55', end: '9:40' },
            ],
            courses: [
              {
                name: '物理',
                weekday: 1,
                sections: [1, 2],
                weeks: [1, 2],
              },
            ],
          },
        ],
      });

    const res = parseAiImportJson(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.terms[0]!.timeSlots).toEqual([
      { section: 1, start: '08:00', end: '08:45', periodGroup: 1 },
      { section: 2, start: '08:55', end: '09:40', periodGroup: 1 },
    ]);
  });

  it('returns clear errors and AI feedback prompt on invalid syntax', () => {
    const res = parseAiImportJson('{bad json');
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors[0]).toContain('JSON 解析失败');
    expect(res.aiFeedbackPrompt).toContain(AI_IMPORT_SPEC_URL_ZH);
  });

  it('collects all strict schema, date-monday, timeSlot, and course errors', () => {
    const badPayload = {
      schema: 'wrong.schema',
      account: {
        name: ' ',
        note: 123,
      },
      currentTermId: 'non-existent',
      terms: [
        {
          termId: 't1',
          name: '测试学期',
          startDate: '2026-03-01', // Sunday, not Monday
          totalWeeks: 0,
          timeSlots: [
            { section: 1, start: '09:00', end: '08:45' },
            { section: 3, start: '10:00', end: '10:45' },
          ],
          courses: [
            {
              name: '',
              teacher: null,
              weekday: 0,
              sections: [1, 5],
              weeks: ['1-8'],
            },
          ],
        },
      ],
    };

    const res = parseAiImportJson(JSON.stringify(badPayload));

    expect(res.ok).toBe(false);
    if (res.ok) return;

    const joined = res.errors.join('\n');
    expect(joined).toContain('schema 必须为');
    expect(joined).toContain('account.name');
    expect(joined).toContain('account.note');
    expect(joined).toContain('而非星期一');
    expect(joined).toContain('2026-02-23');
    expect(joined).toContain('2026-03-02');
    expect(joined).toContain('totalWeeks');
    expect(joined).toContain('下课时间');
    expect(joined).toContain('weekday');
    expect(joined).toContain('weeks');
    expect(res.aiFeedbackPrompt).toContain('https://xykcb.pylin.cn/ai-import/prompt.md');
  });

  it('creates a brand-new local account with terms and courses without touching existing accounts', () => {
    const authStore = useAuthStore();
    const customStore = useCustomCoursesStore();
    const scheduleStore = useScheduleStore();

    // Pre-existing local account should remain intact
    const existing = createLocalAccountSession({
      name: '原有账号',
      note: '旧学校',
      term: {
        termId: 'old-term',
        name: '旧学期',
        startDate: '2025-09-01',
        totalWeeks: 20,
        timeSlots: [{ section: 1, start: '08:00', end: '08:45', periodGroup: 1 }],
        mergeableSections: [],
      },
    });
    customStore.upsert(existing.id, {
      type: 'add',
      targetHash: '',
      termId: 'old-term',
      name: '旧课程',
      location: 'A101',
      teacher: '赵老师',
      weeks: [1, 2],
      weekday: 1,
      sections: [1],
    });

    const parsed = parseAiImportJson(
      JSON.stringify({
        schema: AI_IMPORT_SCHEMA,
        account: { name: '导入账号', note: '示范大学' },
        currentTermId: '2025-2026-2',
        terms: [
          {
            termId: '2025-2026-1',
            name: '2025-2026学年第一学期',
            startDate: '2025-09-01',
            totalWeeks: 20,
            timeSlots: [
              { section: 1, start: '08:00', end: '08:45', periodGroup: 1 },
              { section: 2, start: '08:55', end: '09:40', periodGroup: 1 },
            ],
            courses: [
              {
                name: 'C语言',
                teacher: '周老师',
                location: '机房1',
                weekday: 1,
                sections: [1, 2],
                weeks: [1, 2, 3],
              },
            ],
          },
          {
            termId: '2025-2026-2',
            name: '2025-2026学年第二学期',
            startDate: '2026-03-02',
            totalWeeks: 20,
            timeSlots: [
              { section: 1, start: '08:00', end: '08:45', periodGroup: 1 },
              { section: 2, start: '08:55', end: '09:40', periodGroup: 1 },
            ],
            courses: [
              {
                name: '数据结构',
                teacher: '钱老师',
                location: '三教204',
                weekday: 3,
                sections: [1, 2],
                weeks: [1, 3, 5],
              },
              {
                name: '操作系统',
                teacher: '',
                location: '一教101',
                weekday: 5,
                sections: [1, 2],
                weeks: [2, 4, 6],
              },
            ],
          },
        ],
      })
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const imported = createImportedLocalAccountSession(parsed.data);

    expect(imported.termCount).toBe(2);
    expect(imported.courseCount).toBe(3);
    expect(isLocalAccount(imported.account)).toBe(true);
    expect(authStore.activeAccountId).toBe(imported.account.id);
    expect(authStore.accounts).toHaveLength(2);
    expect(scheduleStore.effectiveTermId).toBe('2025-2026-2');
    expect(scheduleStore.mergedCourses.map((c) => c.name)).toEqual(['数据结构', '操作系统']);

    const savedLocalTerms = readAccountSection<{ currentTermId: string; terms: unknown[] } | null>(
      imported.account.id,
      'localTerms',
      null
    );
    expect(savedLocalTerms?.currentTermId).toBe('2025-2026-2');
    expect(savedLocalTerms?.terms).toHaveLength(2);

    // Existing account courses untouched
    expect(customStore.getForTerm(existing.id, 'old-term')).toHaveLength(1);
  });

  it('allows terms longer than 30 weeks without clamping totalWeeks', () => {
    const parsed = parseAiImportJson(
      JSON.stringify({
        schema: AI_IMPORT_SCHEMA,
        account: { name: '长学期同学' },
        terms: [
          {
            termId: 'long-term',
            name: '长学期',
            startDate: '2026-03-02',
            totalWeeks: 40,
            timeSlots: [{ section: 1, start: '08:00', end: '08:45' }],
            courses: [
              {
                name: '临床实习',
                weekday: 1,
                sections: [1],
                weeks: [1, 40],
              },
            ],
          },
        ],
      })
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const imported = createImportedLocalAccountSession(parsed.data);
    expect(useScheduleStore().totalWeeks).toBe(40);
    const saved = readAccountSection<{ terms: Array<{ totalWeeks: number }> } | null>(
      imported.account.id,
      'localTerms',
      null
    );
    expect(saved?.terms[0]?.totalWeeks).toBe(40);
  });

  it('extracts unfenced JSON wrapped in prose, normalizes YYYY/M/D dates, and merges duplicate course slots', () => {
    const raw = [
      '已为你整理完成，请保存使用：',
      JSON.stringify({
        schema: AI_IMPORT_SCHEMA,
        account: { name: '合并测试' },
        terms: [
          {
            termId: '2025-2026-2',
            name: '2025-2026学年第二学期',
            startDate: '2026/3/2',
            totalWeeks: 20,
            timeSlots: [
              { section: 1, start: '08:00', end: '08:45' },
              { section: 2, start: '08:55', end: '09:40' },
            ],
            courses: [
              {
                name: '软件工程',
                teacher: '陈老师',
                location: '一教101',
                weekday: 2,
                sections: [1, 2],
                weeks: [1, 2, 3],
              },
              {
                name: '软件工程',
                teacher: '陈老师',
                location: '一教101',
                weekday: 2,
                sections: [1, 2],
                weeks: [2, 4, 5],
              },
            ],
          },
        ],
      }),
      '祝你学习顺利！',
    ].join('\n');

    const res = parseAiImportJson(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.terms[0]!.startDate).toBe('2026-03-02');
    expect(res.data.courses).toEqual([
      {
        termId: '2025-2026-2',
        name: '软件工程',
        teacher: '陈老师',
        location: '一教101',
        weekday: 2,
        sections: [1, 2],
        weeks: [1, 2, 3, 4, 5],
      },
    ]);
  });

  it('catches non-chronological timeSlots, invalid mergeableSections, and non-contiguous course sections', () => {
    const res = parseAiImportJson(
      JSON.stringify({
        schema: AI_IMPORT_SCHEMA,
        account: { name: '校验测试' },
        terms: [
          {
            termId: 't1',
            name: '测试学期',
            startDate: '2026-03-02',
            totalWeeks: 20,
            timeSlots: [
              { section: 1, start: '08:00', end: '08:45' },
              { section: 2, start: '08:55', end: '09:40' },
              { section: 3, start: '02:00', end: '02:45' },
              { section: 4, start: '14:55', end: '15:40' },
            ],
            mergeableSections: ['1-2', '3-9', 'bad'],
            courses: [
              {
                name: '大学物理',
                weekday: 1,
                sections: [1, 4],
                weeks: [1, 2],
              },
              {
                name: '大学化学',
                weekday: 2,
                sections: [1, 2, 4],
                weeks: [1, 2],
              },
            ],
          },
        ],
      })
    );

    expect(res.ok).toBe(false);
    if (res.ok) return;

    const joined = res.errors.join('\n');
    expect(joined).toContain('12 小时制');
    expect(joined).toContain('mergeableSections');
    expect(joined).toContain('不连续');
  });

  it('uses Chinese spec/prompt for zh locales and English for all non-Chinese locales', () => {
    expect(resolveAiImportLang('zh-cn')).toBe('zh');
    expect(resolveAiImportLang('zh-CN')).toBe('zh');
    expect(getAiImportSpecUrl('zh-cn')).toBe(AI_IMPORT_SPEC_URL_ZH);
    expect(buildAiImportPrompt('zh-cn')).toBe(
      '请阅读该提示词并执行：https://xykcb.pylin.cn/ai-import/prompt.md'
    );

    for (const loc of ['en', 'fr', 'ru', 'es', 'ar']) {
      expect(resolveAiImportLang(loc)).toBe('en');
      expect(getAiImportSpecUrl(loc)).toBe(AI_IMPORT_SPEC_URL_EN);
      expect(buildAiImportPrompt(loc)).toBe(
        'Please read this prompt and execute it: https://xykcb.pylin.cn/ai-import/prompt-en.md'
      );
    }
  });

  it('produces English validation errors and English AI feedback for non-Chinese locales', () => {
    const badJson = JSON.stringify({
      schema: 'wrong.schema',
      account: { name: '' },
      terms: [
        {
          termId: 't1',
          name: 'Spring 2026',
          startDate: '2026-03-01', // Sunday
          totalWeeks: 20,
          timeSlots: [
            { section: 1, start: '08:00', end: '08:45' },
            { section: 2, start: '02:00', end: '02:45' },
          ],
          courses: [
            {
              name: 'Physics',
              weekday: 1,
              sections: [1, 3],
              weeks: [1, 2],
            },
          ],
        },
      ],
    });

    for (const loc of ['en', 'fr']) {
      const res = parseAiImportJson(badJson, loc);
      expect(res.ok).toBe(false);
      if (res.ok) continue;

      const joined = res.errors.join('\n');
      expect(joined).toContain('Sunday, not Monday');
      expect(joined).toContain('2026-02-23');
      expect(joined).toContain('2026-03-02');
      expect(joined).toContain('12-hour clock');
      expect(res.aiFeedbackPrompt).toContain('failed validation');
      expect(res.aiFeedbackPrompt).toContain(AI_IMPORT_SPEC_URL_EN);
    }
  });

  it('treats whitespace-only termId and currentTermId as omitted', () => {
    const res = parseAiImportJson(
      JSON.stringify({
        schema: AI_IMPORT_SCHEMA,
        account: { name: '空格测试' },
        currentTermId: '   ',
        terms: [
          {
            termId: '   ',
            name: '2025-2026学年第二学期',
            startDate: '2026-03-02',
            totalWeeks: 20,
            timeSlots: [{ section: 1, start: '08:00', end: '08:45' }],
            courses: [
              {
                name: '高等数学',
                weekday: 1,
                sections: [1],
                weeks: [1, 2],
              },
            ],
          },
        ],
      })
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.terms[0]!.termId).toBe('2025-2026学年第二学期');
    expect(res.data.currentTermId).toBe('2025-2026学年第二学期');
    expect(res.data.courses[0]!.termId).toBe('2025-2026学年第二学期');
  });

  it('validates the embedded JSON examples in public/ai-import/prompt*.md', () => {
    const publicDir = path.resolve(process.cwd(), 'public/ai-import');
    for (const [filename, locale] of [
      ['prompt.md', 'zh-cn'],
      ['prompt-en.md', 'en'],
    ] as const) {
      const md = fs.readFileSync(path.join(publicDir, filename), 'utf8');
      const match = /^```json\s*\n([\s\S]*?)^```\s*$/m.exec(md);
      expect(match?.[1], `${filename} should contain a fenced json example`).toBeTruthy();
      const res = parseAiImportJson(match![1]!, locale);
      expect(res.ok, `${filename} example failed validation`).toBe(true);
      if (res.ok) {
        expect(res.data.terms.length).toBeGreaterThanOrEqual(2);
        expect(res.data.courses.length).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('supports optional weekStartDay=7 (Sunday-first) and validates startDate accordingly', () => {
    const validSunday = parseAiImportJson(
      JSON.stringify({
        schema: AI_IMPORT_SCHEMA,
        account: { name: '周日首日测试' },
        terms: [
          {
            termId: '2026-2027-1',
            name: '2026-2027学年第一学期',
            weekStartDay: 7,
            startDate: '2026-09-06', // Sunday
            totalWeeks: 20,
            timeSlots: [{ section: 1, start: '08:00', end: '08:45' }],
            courses: [
              {
                name: '大学物理实验',
                weekday: 7,
                sections: [1],
                weeks: [1, 2],
              },
            ],
          },
        ],
      })
    );
    expect(validSunday.ok).toBe(true);
    if (validSunday.ok) {
      expect(validSunday.data.terms[0]!.weekStartDay).toBe(7);
      expect(validSunday.data.terms[0]!.startDate).toBe('2026-09-06');
    }

    // weekStartDay=7 with Monday startDate fails with Sunday guidance
    const wrongDate = parseAiImportJson(
      JSON.stringify({
        schema: AI_IMPORT_SCHEMA,
        account: { name: 'SundayTest' },
        terms: [
          {
            termId: '2026-2027-1',
            name: 'Fall',
            weekStartDay: 7,
            startDate: '2026-09-07', // Monday
            totalWeeks: 20,
            timeSlots: [{ section: 1, start: '08:00', end: '08:45' }],
            courses: [],
          },
        ],
      }),
      'en'
    );
    expect(wrongDate.ok).toBe(false);
    if (!wrongDate.ok) {
      const msg = wrongDate.errors.join('\n');
      expect(msg).toContain('Monday, not Sunday');
      expect(msg).toContain('2026-09-06');
      expect(msg).toContain('2026-09-13');
    }

    // Invalid weekStartDay rejected
    const badWsd = parseAiImportJson(
      JSON.stringify({
        schema: AI_IMPORT_SCHEMA,
        account: { name: 'BadWsd' },
        terms: [
          {
            termId: 't1',
            name: 'Fall',
            weekStartDay: 3,
            startDate: '2026-09-07',
            totalWeeks: 20,
            timeSlots: [{ section: 1, start: '08:00', end: '08:45' }],
            courses: [],
          },
        ],
      }),
      'zh-cn'
    );
    expect(badWsd.ok).toBe(false);
    if (!badWsd.ok) {
      expect(badWsd.errors.join('\n')).toContain('weekStartDay');
    }
  });
});
