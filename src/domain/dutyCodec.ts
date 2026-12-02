export const DUTY_PROTOCOL_PREFIX = 'XY5:';
export const DUTY_PROTOCOL_VERSION = 5;
export const BASE45_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

const BASE45_INDEX = (() => {
  const map = new Map<string, number>();
  for (let i = 0; i < BASE45_CHARSET.length; i++) {
    map.set(BASE45_CHARSET[i], i);
  }
  return map;
})();

// Standard ISO/IEC 18004 Alphanumeric capacities at Error Correction Level M (Version 1..40)
const QR_ALPHANUMERIC_M_CAPACITIES: readonly number[] = [
  20, 38, 61, 90, 122, 154, 178, 221, 262, 311,
  366, 419, 483, 528, 600, 656, 734, 816, 909, 970,
  1035, 1134, 1248, 1326, 1451, 1542, 1637, 1732, 1839, 1994,
  2113, 2238, 2369, 2506, 2632, 2780, 2894, 3054, 3220, 3391,
];

const EPOCH_2000_UTC_MS = Date.UTC(2000, 0, 1);
const MS_PER_DAY = 86_400_000;

export interface DutyBusyRun {
  weekday: number;
  startSection: number;
  sectionSpan: number;
  weeks: number[];
}

export interface DutyPayloadData {
  version: number;
  termId: string;
  startDate: string;
  totalWeeks: number;
  maxSections: number;
  /** 0 = all weeks; 1..totalWeeks = single specific week */
  scopeWeek: number;
  watermark: string;
  runs: DutyBusyRun[];
}

interface DutyEncodeInput {
  termId: string;
  startDate: string;
  totalWeeks: number;
  maxSections: number;
  /** 0 = all weeks; 1..totalWeeks = single specific week */
  scopeWeek?: number;
  watermark: string;
  runs: DutyBusyRun[];
}

interface DutyEncodeResult {
  text: string;
  bytes: number;
  chars: number;
  qrVersionM: number;
  qrModulesM: number;
}

type DutyDecodeErrorCode =
  | 'INVALID_PREFIX'
  | 'UNSUPPORTED_VERSION'
  | 'CHECKSUM_MISMATCH'
  | 'MALFORMED_PAYLOAD';

type DutyDecodeResult =
  | { ok: true; data: DutyPayloadData; rawBytes: number }
  | { ok: false; code: DutyDecodeErrorCode };

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, Math.round(val)));
}

function encodeUtf8Bounded(text: string, maxBytes: number): Uint8Array {
  const encoder = new TextEncoder();
  const full = encoder.encode(text);
  if (full.length <= maxBytes) return full;

  let current = '';
  for (const ch of text) {
    const candidate = current + ch;
    if (encoder.encode(candidate).length > maxBytes) {
      break;
    }
    current = candidate;
  }
  return encoder.encode(current);
}

/**
 * Computes CRC-16/CCITT-FALSE over the supplied bytes.
 */
function crc16Ccitt(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

/**
 * Encodes arbitrary bytes into RFC 9285 Base45 text (QR Alphanumeric friendly).
 */
function encodeBase45(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 2) {
    if (i + 1 < bytes.length) {
      let val = (bytes[i] << 8) | bytes[i + 1];
      const e = val % 45;
      val = Math.floor(val / 45);
      const d = val % 45;
      const c = Math.floor(val / 45);
      out += BASE45_CHARSET[e] + BASE45_CHARSET[d] + BASE45_CHARSET[c];
    } else {
      let val = bytes[i];
      const d = val % 45;
      const c = Math.floor(val / 45);
      out += BASE45_CHARSET[d] + BASE45_CHARSET[c];
    }
  }
  return out;
}

/**
 * Decodes RFC 9285 Base45 text back to raw bytes; returns null on invalid input.
 */
function decodeBase45(text: string): Uint8Array | null {
  if (text.length % 3 === 1) return null;
  const out: number[] = [];

  for (let i = 0; i < text.length; i += 3) {
    const remaining = text.length - i;
    if (remaining >= 3) {
      const e = BASE45_INDEX.get(text[i]);
      const d = BASE45_INDEX.get(text[i + 1]);
      const c = BASE45_INDEX.get(text[i + 2]);
      if (e === undefined || d === undefined || c === undefined) return null;
      const val = e + d * 45 + c * 2025;
      if (val > 0xffff) return null;
      out.push((val >> 8) & 0xff, val & 0xff);
    } else {
      const d = BASE45_INDEX.get(text[i]);
      const c = BASE45_INDEX.get(text[i + 1]);
      if (d === undefined || c === undefined) return null;
      const val = d + c * 45;
      if (val > 0xff) return null;
      out.push(val);
    }
  }

  return new Uint8Array(out);
}

/**
 * Packs a YYYY-MM-DD start date as unsigned days since 2000-01-01 UTC (0 = unset).
 */
function encodeStartDateDays(dateStr: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return 0;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const utc = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(utc)) return 0;
  const parsed = new Date(utc);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day
  ) {
    return 0;
  }
  const diff = Math.round((utc - EPOCH_2000_UTC_MS) / MS_PER_DAY);
  if (diff < 1 || diff > 0xffff) return 0;
  return diff;
}

/**
 * Unpacks unsigned days since 2000-01-01 UTC into YYYY-MM-DD (or '' if 0).
 */
function decodeStartDateDays(days: number): string {
  if (!Number.isInteger(days) || days <= 0 || days > 0xffff) return '';
  const dt = new Date(EPOCH_2000_UTC_MS + days * MS_PER_DAY);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Estimates the minimum QR version and module width for an Alphanumeric payload at level M.
 */
function estimateQrAlphanumericM(charCount: number): { version: number; modules: number } {
  for (let i = 0; i < QR_ALPHANUMERIC_M_CAPACITIES.length; i++) {
    if (charCount <= QR_ALPHANUMERIC_M_CAPACITIES[i]) {
      const version = i + 1;
      return { version, modules: 17 + version * 4 };
    }
  }
  return { version: 40, modules: 177 };
}

function weeksToMaskBytes(weeks: number[], weekMaskBytes: number, totalWeeks: number): Uint8Array {
  const mask = new Uint8Array(weekMaskBytes);
  for (const w of weeks) {
    if (!Number.isInteger(w) || w < 1 || w > totalWeeks) continue;
    const bitIdx = w - 1;
    mask[bitIdx >> 3] |= 1 << (bitIdx & 7);
  }
  return mask;
}

function maskBytesToHex(mask: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < mask.length; i++) {
    hex += mask[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function maskBytesToWeeks(mask: Uint8Array, totalWeeks: number): number[] {
  const weeks: number[] = [];
  for (let w = 1; w <= totalWeeks; w++) {
    const bitIdx = w - 1;
    if ((mask[bitIdx >> 3] & (1 << (bitIdx & 7))) !== 0) {
      weeks.push(w);
    }
  }
  return weeks;
}

function packRunUint16(run: DutyBusyRun): number {
  return (
    (((run.weekday - 1) & 0x7) << 13) |
    (((run.startSection - 1) & 0x1f) << 8) |
    (((run.sectionSpan - 1) & 0x1f) << 3)
  );
}

/**
 * Merges official and custom courses into deduplicated contiguous section runs per identical week pattern.
 */
export function buildBusyRunsFromCourses(
  courses: ReadonlyArray<{ weekday: number; sections: ReadonlyArray<number>; weeks: ReadonlyArray<number> }>,
  totalWeeks: number,
  maxSections: number,
  scopeWeek = 0
): DutyBusyRun[] {
  const clampedWeeks = clampInt(totalWeeks, 1, 32);
  const clampedSections = clampInt(maxSections, 1, 24);
  const clampedScope = clampInt(scopeWeek, 0, clampedWeeks);
  const maskBytesLen = Math.ceil(clampedWeeks / 8);

  const cellMasks = Array.from({ length: 7 }, () =>
    Array.from({ length: clampedSections }, () => new Uint8Array(maskBytesLen))
  );

  for (const course of courses) {
    const dayIdx = course.weekday - 1;
    if (dayIdx < 0 || dayIdx >= 7) continue;

    const validWeeks: number[] = [];
    for (const w of course.weeks) {
      if (!Number.isInteger(w) || w < 1 || w > clampedWeeks) continue;
      if (clampedScope > 0 && w !== clampedScope) continue;
      validWeeks.push(w);
    }
    if (validWeeks.length === 0) continue;

    for (const sec of course.sections) {
      const secIdx = sec - 1;
      if (secIdx < 0 || secIdx >= clampedSections) continue;
      const mask = cellMasks[dayIdx][secIdx];
      for (const w of validWeeks) {
        const bitIdx = w - 1;
        mask[bitIdx >> 3] |= 1 << (bitIdx & 7);
      }
    }
  }

  const runs: DutyBusyRun[] = [];
  for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
    let secIdx = 0;
    while (secIdx < clampedSections) {
      const mask = cellMasks[dayIdx][secIdx];
      const hex = maskBytesToHex(mask);
      const hasAnyWeek = mask.some((b) => b !== 0);
      if (!hasAnyWeek) {
        secIdx += 1;
        continue;
      }

      let span = 1;
      while (secIdx + span < clampedSections && maskBytesToHex(cellMasks[dayIdx][secIdx + span]) === hex) {
        span += 1;
      }

      runs.push({
        weekday: dayIdx + 1,
        startSection: secIdx + 1,
        sectionSpan: span,
        weeks: clampedScope > 0 ? [clampedScope] : maskBytesToWeeks(mask, clampedWeeks),
      });
      secIdx += span;
    }
  }

  return runs;
}

/**
 * Encodes V5 metadata and sparse 0/1 occupancy runs into an XY5:<Base45> QR string.
 */
export function encodeDutyPayload(input: DutyEncodeInput): DutyEncodeResult {
  const totalWeeks = clampInt(input.totalWeeks, 1, 32);
  const maxSections = clampInt(input.maxSections, 1, 24);
  const scopeWeek = clampInt(input.scopeWeek ?? 0, 0, totalWeeks);
  const weekMaskBytes = Math.ceil(totalWeeks / 8);
  const startDateDays = encodeStartDateDays(input.startDate);
  const watermarkBytes = encodeUtf8Bounded(input.watermark.trim(), 64);
  const termIdBytes = encodeUtf8Bounded(input.termId.trim(), 32);

  const normalizedCourses = input.runs.map((run) => ({
    weekday: run.weekday,
    sections: Array.from({ length: Math.max(0, run.sectionSpan) }, (_, idx) => run.startSection + idx),
    weeks: run.weeks,
  }));
  const canonicalRuns = buildBusyRunsFromCourses(normalizedCourses, totalWeeks, maxSections, scopeWeek);

  const body: number[] = [];
  body.push(
    DUTY_PROTOCOL_VERSION,
    (startDateDays >> 8) & 0xff,
    startDateDays & 0xff,
    totalWeeks,
    maxSections,
    scopeWeek,
    watermarkBytes.length
  );
  for (const b of watermarkBytes) body.push(b);
  body.push(termIdBytes.length);
  for (const b of termIdBytes) body.push(b);

  if (scopeWeek > 0) {
    const cappedRuns = canonicalRuns.slice(0, 255);
    body.push(cappedRuns.length);
    for (const run of cappedRuns) {
      const packed = packRunUint16(run);
      body.push((packed >> 8) & 0xff, packed & 0xff);
    }
  } else {
    const grouped = new Map<string, { mask: Uint8Array; runs: DutyBusyRun[] }>();
    for (const run of canonicalRuns) {
      const mask = weeksToMaskBytes(run.weeks, weekMaskBytes, totalWeeks);
      if (!mask.some((b) => b !== 0)) continue;
      const hex = maskBytesToHex(mask);
      let bucket = grouped.get(hex);
      if (!bucket) {
        bucket = { mask, runs: [] };
        grouped.set(hex, bucket);
      }
      bucket.runs.push(run);
    }

    const sortedGroups = Array.from(grouped.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(0, 255)
      .map(([, group]) => ({
        mask: group.mask,
        runs: group.runs
          .slice()
          .sort((a, b) => a.weekday - b.weekday || a.startSection - b.startSection)
          .slice(0, 255),
      }));

    body.push(sortedGroups.length);
    for (const group of sortedGroups) {
      for (const b of group.mask) body.push(b);
      body.push(group.runs.length);
      for (const run of group.runs) {
        const packed = packRunUint16(run);
        body.push((packed >> 8) & 0xff, packed & 0xff);
      }
    }
  }

  const payloadWithoutCrc = new Uint8Array(body);
  const crc = crc16Ccitt(payloadWithoutCrc);
  const finalBytes = new Uint8Array(payloadWithoutCrc.length + 2);
  finalBytes.set(payloadWithoutCrc, 0);
  finalBytes[payloadWithoutCrc.length] = (crc >> 8) & 0xff;
  finalBytes[payloadWithoutCrc.length + 1] = crc & 0xff;

  const text = `${DUTY_PROTOCOL_PREFIX}${encodeBase45(finalBytes)}`;
  const qrEstimate = estimateQrAlphanumericM(text.length);
  return {
    text,
    bytes: finalBytes.length,
    chars: text.length,
    qrVersionM: qrEstimate.version,
    qrModulesM: qrEstimate.modules,
  };
}

/**
 * Decodes an XY5:<Base45> string back into structured V5 metadata and sparse course runs.
 */
export function decodeDutyPayload(rawText: string): DutyDecodeResult {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith(DUTY_PROTOCOL_PREFIX)) {
    return { ok: false, code: 'INVALID_PREFIX' };
  }

  const encodedPart = trimmed.slice(DUTY_PROTOCOL_PREFIX.length);
  const raw = decodeBase45(encodedPart);
  if (!raw || raw.length < 11) {
    return { ok: false, code: 'MALFORMED_PAYLOAD' };
  }

  const version = raw[0];
  if (version !== DUTY_PROTOCOL_VERSION) {
    return { ok: false, code: 'UNSUPPORTED_VERSION' };
  }

  const dataLen = raw.length - 2;
  const expectedCrc = (raw[dataLen] << 8) | raw[dataLen + 1];
  const actualCrc = crc16Ccitt(raw.subarray(0, dataLen));
  if (expectedCrc !== actualCrc) {
    return { ok: false, code: 'CHECKSUM_MISMATCH' };
  }

  const startDateDays = (raw[1] << 8) | raw[2];
  const totalWeeks = raw[3];
  const maxSections = raw[4];
  const scopeWeek = raw[5];
  if (
    totalWeeks < 1 ||
    totalWeeks > 32 ||
    maxSections < 1 ||
    maxSections > 24 ||
    scopeWeek > totalWeeks
  ) {
    return { ok: false, code: 'MALFORMED_PAYLOAD' };
  }

  const weekMaskBytes = Math.ceil(totalWeeks / 8);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let cursor = 6;
  if (cursor >= dataLen) return { ok: false, code: 'MALFORMED_PAYLOAD' };

  const watermarkLen = raw[cursor++];
  if (cursor + watermarkLen > dataLen) return { ok: false, code: 'MALFORMED_PAYLOAD' };
  const watermark = decoder.decode(raw.subarray(cursor, cursor + watermarkLen));
  cursor += watermarkLen;

  if (cursor >= dataLen) return { ok: false, code: 'MALFORMED_PAYLOAD' };
  const termIdLen = raw[cursor++];
  if (cursor + termIdLen > dataLen) return { ok: false, code: 'MALFORMED_PAYLOAD' };
  const termId = decoder.decode(raw.subarray(cursor, cursor + termIdLen));
  cursor += termIdLen;

  if (cursor >= dataLen) return { ok: false, code: 'MALFORMED_PAYLOAD' };

  const runs: DutyBusyRun[] = [];
  const parsePackedRuns = (count: number, weeks: number[]): boolean => {
    if (cursor + count * 2 > dataLen) return false;
    for (let r = 0; r < count; r++) {
      const packed = (raw[cursor] << 8) | raw[cursor + 1];
      cursor += 2;
      const weekday = ((packed >> 13) & 0x7) + 1;
      const startSection = ((packed >> 8) & 0x1f) + 1;
      const sectionSpan = ((packed >> 3) & 0x1f) + 1;
      if (
        weekday < 1 ||
        weekday > 7 ||
        startSection < 1 ||
        startSection + sectionSpan - 1 > maxSections
      ) {
        return false;
      }
      runs.push({
        weekday,
        startSection,
        sectionSpan,
        weeks,
      });
    }
    return true;
  };

  if (scopeWeek > 0) {
    const runCount = raw[cursor++];
    if (!parsePackedRuns(runCount, [scopeWeek])) {
      return { ok: false, code: 'MALFORMED_PAYLOAD' };
    }
  } else {
    const groupCount = raw[cursor++];
    for (let g = 0; g < groupCount; g++) {
      if (cursor + weekMaskBytes + 1 > dataLen) {
        return { ok: false, code: 'MALFORMED_PAYLOAD' };
      }
      const mask = raw.subarray(cursor, cursor + weekMaskBytes);
      cursor += weekMaskBytes;
      const weeks = maskBytesToWeeks(mask, totalWeeks);
      const runCount = raw[cursor++];
      if (!parsePackedRuns(runCount, weeks)) {
        return { ok: false, code: 'MALFORMED_PAYLOAD' };
      }
    }
  }

  if (cursor !== dataLen) {
    return { ok: false, code: 'MALFORMED_PAYLOAD' };
  }

  runs.sort((a, b) => a.weekday - b.weekday || a.startSection - b.startSection);

  return {
    ok: true,
    rawBytes: raw.length,
    data: {
      version,
      termId,
      startDate: decodeStartDateDays(startDateDays),
      totalWeeks,
      maxSections,
      scopeWeek,
      watermark,
      runs,
    },
  };
}

/**
 * Checks whether any busy run covers the given (week, weekday, section).
 */
export function isBusyAt(
  runs: ReadonlyArray<DutyBusyRun>,
  week: number,
  weekday: number,
  section: number
): boolean {
  for (const run of runs) {
    if (run.weekday !== weekday) continue;
    if (section < run.startSection || section >= run.startSection + run.sectionSpan) continue;
    if (run.weeks.includes(week)) return true;
  }
  return false;
}

/**
 * Produces a deterministic fingerprint for deduplicating repeated QR imports of the same member.
 */
export function buildDutyFingerprint(data: DutyPayloadData): string {
  const reencoded = encodeDutyPayload({
    termId: data.termId,
    startDate: data.startDate,
    totalWeeks: data.totalWeeks,
    maxSections: data.maxSections,
    scopeWeek: data.scopeWeek,
    watermark: data.watermark,
    runs: data.runs,
  });
  return reencoded.text;
}
