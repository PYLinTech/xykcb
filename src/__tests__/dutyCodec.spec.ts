import { describe, expect, it } from 'vitest';
import {
  BASE45_CHARSET,
  buildBusyRunsFromCourses,
  decodeDutyPayload,
  DUTY_PROTOCOL_PREFIX,
  DUTY_PROTOCOL_VERSION,
  encodeDutyPayload,
  isBusyAt,
} from '@/domain/dutyCodec';

describe('dutyCodec (XY5 v5 sparse QR codec)', () => {
  it('encodes v5 metadata + merged official/custom courses into compact QR Alphanumeric Base45 and roundtrips cleanly', () => {
    const runs = buildBusyRunsFromCourses(
      [
        // Official courses
        { weekday: 1, sections: [1, 2], weeks: [1, 2, 3, 4, 5, 6, 7, 8] },
        { weekday: 1, sections: [3, 4], weeks: [1, 2, 3, 4, 5, 6, 7, 8] },
        // Overlapping custom course extending section 2 & adding section 5 in same weeks
        { weekday: 1, sections: [2, 5], weeks: [1, 2, 3, 4, 5, 6, 7, 8] },
        // Another day with partial weeks
        { weekday: 3, sections: [5, 6, 7], weeks: [2, 4, 6, 8] },
      ],
      20,
      10
    );

    // Adjacent sections 1..5 with identical week mask should merge into a single contiguous run
    expect(runs).toEqual([
      {
        weekday: 1,
        startSection: 1,
        sectionSpan: 5,
        weeks: [1, 2, 3, 4, 5, 6, 7, 8],
      },
      {
        weekday: 3,
        startSection: 5,
        sectionSpan: 3,
        weeks: [2, 4, 6, 8],
      },
    ]);

    const encoded = encodeDutyPayload({
      termId: '2026-2027-1',
      startDate: '2026-09-07',
      totalWeeks: 20,
      maxSections: 10,
      scopeWeek: 0,
      watermark: '计科2301 林小雨',
      runs,
    });

    expect(encoded.text.startsWith(DUTY_PROTOCOL_PREFIX)).toBe(true);
    for (const ch of encoded.text) {
      expect(BASE45_CHARSET.includes(ch)).toBe(true);
    }
    expect(encoded.bytes).toBeLessThan(80);
    expect(encoded.qrVersionM).toBeLessThanOrEqual(6);

    const decoded = decodeDutyPayload(encoded.text);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.data.version).toBe(DUTY_PROTOCOL_VERSION);
    expect(decoded.data.termId).toBe('2026-2027-1');
    expect(decoded.data.startDate).toBe('2026-09-07');
    expect(decoded.data.totalWeeks).toBe(20);
    expect(decoded.data.maxSections).toBe(10);
    expect(decoded.data.scopeWeek).toBe(0);
    expect(decoded.data.watermark).toBe('计科2301 林小雨');
    expect(decoded.data.runs).toEqual(runs);

    expect(isBusyAt(decoded.data.runs, 4, 1, 3)).toBe(true);
    expect(isBusyAt(decoded.data.runs, 9, 1, 3)).toBe(false);
    expect(isBusyAt(decoded.data.runs, 2, 3, 7)).toBe(true);
    expect(isBusyAt(decoded.data.runs, 3, 3, 7)).toBe(false);
  });

  it('encodes single-week scope without week masks and filters non-matching weeks', () => {
    const rawCourses = [
      { weekday: 1, sections: [1, 2], weeks: [1, 2, 8] },
      { weekday: 2, sections: [3, 4], weeks: [1, 2, 3] }, // NOT in week 8
      { weekday: 4, sections: [5, 6], weeks: [8] },
    ];
    const week8Runs = buildBusyRunsFromCourses(rawCourses, 20, 10, 8);
    expect(week8Runs).toEqual([
      { weekday: 1, startSection: 1, sectionSpan: 2, weeks: [8] },
      { weekday: 4, startSection: 5, sectionSpan: 2, weeks: [8] },
    ]);

    const allEncoded = encodeDutyPayload({
      termId: '2026-2027-1',
      startDate: '2026-09-07',
      totalWeeks: 20,
      maxSections: 10,
      scopeWeek: 0,
      watermark: '单周成员',
      runs: buildBusyRunsFromCourses(rawCourses, 20, 10, 0),
    });

    const singleEncoded = encodeDutyPayload({
      termId: '2026-2027-1',
      startDate: '2026-09-07',
      totalWeeks: 20,
      maxSections: 10,
      scopeWeek: 8,
      watermark: '单周成员',
      runs: week8Runs,
    });

    expect(singleEncoded.bytes).toBeLessThan(allEncoded.bytes);

    const decoded = decodeDutyPayload(singleEncoded.text);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.data.scopeWeek).toBe(8);
    expect(decoded.data.runs).toEqual([
      { weekday: 1, startSection: 1, sectionSpan: 2, weeks: [8] },
      { weekday: 4, startSection: 5, sectionSpan: 2, weeks: [8] },
    ]);
    expect(isBusyAt(decoded.data.runs, 8, 1, 2)).toBe(true);
    expect(isBusyAt(decoded.data.runs, 8, 2, 3)).toBe(false);
  });

  it('roundtrips an empty schedule cleanly', () => {
    const encoded = encodeDutyPayload({
      termId: '2026-2027-2',
      startDate: '',
      totalWeeks: 18,
      maxSections: 12,
      scopeWeek: 0,
      watermark: '空课成员',
      runs: [],
    });

    const decoded = decodeDutyPayload(encoded.text);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.data.version).toBe(5);
    expect(decoded.data.startDate).toBe('');
    expect(decoded.data.totalWeeks).toBe(18);
    expect(decoded.data.maxSections).toBe(12);
    expect(decoded.data.scopeWeek).toBe(0);
    expect(decoded.data.watermark).toBe('空课成员');
    expect(decoded.data.runs).toEqual([]);
  });

  it('rejects invalid prefix, tampered checksum, and malformed strings', () => {
    const valid = encodeDutyPayload({
      termId: '2026-2027-1',
      startDate: '2026-09-07',
      totalWeeks: 20,
      maxSections: 10,
      scopeWeek: 0,
      watermark: 'Tester',
      runs: [{ weekday: 2, startSection: 1, sectionSpan: 2, weeks: [1, 2] }],
    });

    expect(decodeDutyPayload('HELLO_WORLD')).toEqual({ ok: false, code: 'INVALID_PREFIX' });
    expect(decodeDutyPayload('XY5:1')).toEqual({ ok: false, code: 'MALFORMED_PAYLOAD' });

    const lastChar = valid.text[valid.text.length - 1];
    const replacementChar = lastChar === '0' ? '1' : '0';
    const tampered = valid.text.slice(0, -1) + replacementChar;
    const tamperedResult = decodeDutyPayload(tampered);
    expect(tamperedResult.ok).toBe(false);
    if (!tamperedResult.ok) {
      expect(['CHECKSUM_MISMATCH', 'MALFORMED_PAYLOAD']).toContain(tamperedResult.code);
    }
  });
});
