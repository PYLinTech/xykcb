import {
  buildDutyCellKey,
  computeMemberFreeSlotCounts,
  computeMemberShiftCounts,
  getCellAvailability,
  type DutyCellKey,
  type DutyMember,
  type DutySlot,
} from '@/domain/dutyScheduler';
import { getFirstWeekMonday, parseDateOnly } from '@/domain/scheduleEngine';
import { normalizeLocale, type AppLocale } from '@/i18n';
import {
  buildInlineStringCell,
  buildNumericCell,
  colLetter,
  createZipArchive,
  encodeUtf8,
  escapeXml,
  sanitizeFilePart,
  triggerBlobDownload,
  type ZipInputEntry,
} from '@/utils/xlsxZip';

export type DutyExportContentMode = 'roster' | 'freeTime';

interface DutyExportCopy {
  periodCol: string;
  slotLabel: (label: string) => string;
  slotLabelCompact: (label: string) => string;
  offCell: string;
  rosterTitle: string;
  rosterSheet: string;
  rosterWeekBanner: (w: number) => string;
  freeTimeTitle: string;
  freeTimeSheet: string;
  freeTimeWeekBanner: (w: number) => string;
  weekSheet: (w: number) => string;
  weekPrefix: (w: number) => string;
  summaryTitle: string;
  summarySheet: string;
  summaryHeaders: [string, string, string, string];
  freeSummaryTitle: string;
  freeSummarySheet: string;
  freeSummaryHeaders: [string, string, string];
  listSeparator: string;
}

const DUTY_EXPORT_COPY: Record<AppLocale, DutyExportCopy> = {
  'zh-cn': {
    periodCol: '时段',
    slotLabel: (label) => `第 ${label} 节`,
    slotLabelCompact: (label) => `第${label}节`,
    offCell: '不排班',
    rosterTitle: '排班表',
    rosterSheet: '排班表',
    rosterWeekBanner: (w) => `第${w}周 排班表`,
    freeTimeTitle: '空课表',
    freeTimeSheet: '空课表',
    freeTimeWeekBanner: (w) => `第${w}周 空课表`,
    weekSheet: (w) => `第${w}周`,
    weekPrefix: (w) => `第${w}周 `,
    summaryTitle: '排班统计',
    summarySheet: '排班统计',
    summaryHeaders: ['成员', '排班次数', '空课总数', '排班明细'],
    freeSummaryTitle: '空课统计',
    freeSummarySheet: '空课统计',
    freeSummaryHeaders: ['成员', '空课总数', '空闲时段明细'],
    listSeparator: '、',
  },
  en: {
    periodCol: 'Period',
    slotLabel: (label) => `Per. ${label}`,
    slotLabelCompact: (label) => `Per. ${label}`,
    offCell: 'Off',
    rosterTitle: 'Duty Roster',
    rosterSheet: 'Duty Roster',
    rosterWeekBanner: (w) => `Week ${w} Duty Roster`,
    freeTimeTitle: 'Availability Table',
    freeTimeSheet: 'Availability',
    freeTimeWeekBanner: (w) => `Week ${w} Availability`,
    weekSheet: (w) => `Week ${w}`,
    weekPrefix: (w) => `W${w} `,
    summaryTitle: 'Shift Summary',
    summarySheet: 'Shift Summary',
    summaryHeaders: ['Member', 'Shifts', 'Free Slots', 'Assigned Details'],
    freeSummaryTitle: 'Availability Summary',
    freeSummarySheet: 'Availability Summary',
    freeSummaryHeaders: ['Member', 'Free Slots', 'Free Slot Details'],
    listSeparator: ', ',
  },
  fr: {
    periodCol: 'Créneau',
    slotLabel: (label) => `Cr. ${label}`,
    slotLabelCompact: (label) => `Cr. ${label}`,
    offCell: 'Fermé',
    rosterTitle: 'Planning de garde',
    rosterSheet: 'Planning',
    rosterWeekBanner: (w) => `Semaine ${w} · Planning`,
    freeTimeTitle: 'Tableau des dispos',
    freeTimeSheet: 'Disponibilités',
    freeTimeWeekBanner: (w) => `Semaine ${w} · Disponibilités`,
    weekSheet: (w) => `Semaine ${w}`,
    weekPrefix: (w) => `S${w} `,
    summaryTitle: 'Récapitulatif des gardes',
    summarySheet: 'Récapitulatif',
    summaryHeaders: ['Membre', 'Gardes', 'Créneaux libres', 'Détails des gardes'],
    freeSummaryTitle: 'Récapitulatif des dispos',
    freeSummarySheet: 'Bilan dispos',
    freeSummaryHeaders: ['Membre', 'Créneaux libres', 'Détail des dispos'],
    listSeparator: ', ',
  },
  ru: {
    periodCol: 'Время',
    slotLabel: (label) => `Зан. ${label}`,
    slotLabelCompact: (label) => `Зан. ${label}`,
    offCell: 'Выкл',
    rosterTitle: 'График дежурств',
    rosterSheet: 'График дежурств',
    rosterWeekBanner: (w) => `${w}-я неделя · График дежурств`,
    freeTimeTitle: 'Таблица свободных окон',
    freeTimeSheet: 'Свободные окна',
    freeTimeWeekBanner: (w) => `${w}-я неделя · Свободные окна`,
    weekSheet: (w) => `Неделя ${w}`,
    weekPrefix: (w) => `Н${w} `,
    summaryTitle: 'Сводка смен',
    summarySheet: 'Сводка смен',
    summaryHeaders: ['Участник', 'Смен', 'Свободных окон', 'Назначенные смены'],
    freeSummaryTitle: 'Сводка свободных окон',
    freeSummarySheet: 'Сводка окон',
    freeSummaryHeaders: ['Участник', 'Свободных окон', 'Свободные слоты'],
    listSeparator: ', ',
  },
  es: {
    periodCol: 'Franja',
    slotLabel: (label) => `H. ${label}`,
    slotLabelCompact: (label) => `H. ${label}`,
    offCell: 'Libre',
    rosterTitle: 'Cuadrante de turnos',
    rosterSheet: 'Cuadrante',
    rosterWeekBanner: (w) => `Semana ${w} · Cuadrante`,
    freeTimeTitle: 'Tabla de horas libres',
    freeTimeSheet: 'Horas libres',
    freeTimeWeekBanner: (w) => `Semana ${w} · Horas libres`,
    weekSheet: (w) => `Semana ${w}`,
    weekPrefix: (w) => `S${w} `,
    summaryTitle: 'Resumen de turnos',
    summarySheet: 'Resumen',
    summaryHeaders: ['Miembro', 'Turnos', 'Horas libres', 'Detalle de turnos'],
    freeSummaryTitle: 'Resumen de disponibilidad',
    freeSummarySheet: 'Resumen libres',
    freeSummaryHeaders: ['Miembro', 'Horas libres', 'Franjas libres'],
    listSeparator: ', ',
  },
  ar: {
    periodCol: 'الفترة',
    slotLabel: (label) => `ح ${label}`,
    slotLabelCompact: (label) => `ح ${label}`,
    offCell: 'مغلق',
    rosterTitle: 'جدول المناوبات',
    rosterSheet: 'جدول المناوبات',
    rosterWeekBanner: (w) => `الأسبوع ${w} · جدول المناوبات`,
    freeTimeTitle: 'جدول أوقات الفراغ',
    freeTimeSheet: 'أوقات الفراغ',
    freeTimeWeekBanner: (w) => `الأسبوع ${w} · أوقات الفراغ`,
    weekSheet: (w) => `الأسبوع ${w}`,
    weekPrefix: (w) => `أ${w} `,
    summaryTitle: 'إحصاء المناوبات',
    summarySheet: 'إحصاء المناوبات',
    summaryHeaders: ['العضو', 'المناوبات', 'فترات الفراغ', 'تفاصيل المناوبات'],
    freeSummaryTitle: 'إحصاء أوقات الفراغ',
    freeSummarySheet: 'إحصاء الفراغ',
    freeSummaryHeaders: ['العضو', 'فترات الفراغ', 'الأوقات المتاحة'],
    listSeparator: '، ',
  },
};

function getDutyExportCopy(locale: string): DutyExportCopy {
  return DUTY_EXPORT_COPY[normalizeLocale(locale)];
}

function isZhCnLocaleOrBool(localeOrIsEn: string | boolean): boolean {
  if (typeof localeOrIsEn === 'boolean') return !localeOrIsEn;
  return normalizeLocale(localeOrIsEn) === 'zh-cn';
}

interface ExportDutyWeekRoster {
  week: number;
  assignments: Record<DutyCellKey, ReadonlyArray<string>>;
  disabledCells?: ReadonlySet<DutyCellKey>;
}

interface ExportDutyOptions {
  title: string;
  subtitle: string;
  slots: ReadonlyArray<DutySlot>;
  weekdays: ReadonlyArray<number>;
  weekdayLabels: Record<number, string>;
  members: ReadonlyArray<DutyMember>;
  assignments: Record<DutyCellKey, ReadonlyArray<string>>;
  disabledCells?: ReadonlySet<DutyCellKey>;
  targetWeeks: ReadonlyArray<number>;
  weekRosters?: ReadonlyArray<ExportDutyWeekRoster>;
  startDate?: string;
  locale: string;
}

function formatSlotRowHeader(slot: DutySlot, copy: DutyExportCopy): string {
  const base = copy.slotLabel(slot.label);
  return slot.subLabel ? `${base}\n(${slot.subLabel})` : base;
}

export function formatWeekdayWithDate(
  weekday: number,
  weekdayLabel: string,
  week: number,
  startDate: string | undefined,
  localeOrIsEn: string | boolean
): string {
  const base = parseDateOnly(startDate);
  if (!base) return weekdayLabel;
  const firstMonday = getFirstWeekMonday(base);
  const targetDate = new Date(
    firstMonday.getFullYear(),
    firstMonday.getMonth(),
    firstMonday.getDate() + (Math.max(1, week) - 1) * 7 + (weekday - 1)
  );
  const dateLabel = `${targetDate.getMonth() + 1}.${targetDate.getDate()}`;
  return isZhCnLocaleOrBool(localeOrIsEn)
    ? `${weekdayLabel}（${dateLabel}）`
    : `${weekdayLabel} (${dateLabel})`;
}

function buildBannerRowXml(title: string, colCount: number): string {
  const cells = [
    buildInlineStringCell('A1', title, 1),
    ...Array.from({ length: Math.max(0, colCount - 1) }, (_, idx) =>
      `<c r="${colLetter(idx + 1)}1" s="1"/>`
    ),
  ].join('');
  return `<row r="1" ht="36" customHeight="1">${cells}</row>`;
}

function buildGridSheetViewsXml(isFirstSheet: boolean): string {
  const tabSel = isFirstSheet ? ' tabSelected="1"' : '';
  return `<sheetViews><sheetView${tabSel} workbookViewId="0"><pane ySplit="2" xSplit="1" topLeftCell="B3" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>`;
}

function buildPrintSheetPrXml(): string {
  return '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>';
}

function buildLandscapePageSetupXml(): string {
  return [
    '<printOptions horizontalCentered="1"/>',
    '<pageMargins left="0.5" right="0.5" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>',
    '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>',
  ].join('');
}

function resolveCellDisplay(
  cellKey: DutyCellKey,
  assignments: Record<DutyCellKey, ReadonlyArray<string>>,
  memberMap: Map<string, DutyMember>,
  disabledCells: ReadonlySet<DutyCellKey>,
  copy: DutyExportCopy
): { text: string; disabled: boolean } {
  if (disabledCells.has(cellKey)) {
    return { text: copy.offCell, disabled: true };
  }
  const ids = assignments[cellKey] || [];
  const names = ids.map((id) => memberMap.get(id)?.name).filter((n): n is string => Boolean(n));
  return { text: names.join('\n'), disabled: false };
}

function buildStylesXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<fonts count="5">',
    '<font><sz val="11"/><color rgb="FF000000"/><name val="PingFang SC"/></font>',
    '<font><sz val="14"/><b/><color rgb="FF000000"/><name val="PingFang SC"/></font>',
    '<font><sz val="11"/><b/><color rgb="FF000000"/><name val="PingFang SC"/></font>',
    '<font><sz val="10.5"/><b/><color rgb="FF1F1F1F"/><name val="PingFang SC"/></font>',
    '<font><sz val="10.5"/><i/><color rgb="FF737373"/><name val="PingFang SC"/></font>',
    '</fonts>',
    '<fills count="5">',
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFAFAFA"/><bgColor indexed="64"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF6F6F6"/><bgColor indexed="64"/></patternFill></fill>',
    '</fills>',
    '<borders count="2">',
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left style="thin"><color rgb="FF000000"/></left><right style="thin"><color rgb="FF000000"/></right><top style="thin"><color rgb="FF000000"/></top><bottom style="thin"><color rgb="FF000000"/></bottom><diagonal/></border>',
    '</borders>',
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    '<cellXfs count="12">',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    // 1: Row 1 merged banner title
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>',
    // 2: Row 2 column header
    '<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>',
    // 3: Column A (Period - odd row)
    '<xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>',
    // 4: Regular grid cell (odd row)
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>',
    // 5: Zebra grid cell (even row)
    '<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>',
    // 6: Disabled cell (Off)
    '<xf numFmtId="0" fontId="4" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>',
    // 7: Summary detail text cell (odd row)
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>',
    // 8: Summary numeric/label centered cell (odd row)
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    // 9: Column A (Period - even row)
    '<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>',
    // 10: Summary detail text cell (even row)
    '<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>',
    // 11: Summary numeric/label centered cell (even row)
    '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    '</cellXfs>',
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
    '</styleSheet>',
  ].join('');
}

function buildRosterWorksheetXml(
  options: ExportDutyOptions,
  copy: DutyExportCopy,
  week: number,
  assignmentsOverride?: Record<DutyCellKey, ReadonlyArray<string>>,
  disabledOverride?: ReadonlySet<DutyCellKey>,
  sheetTitleOverride?: string,
  isFirstSheet = false
): string {
  const disabledSet = disabledOverride ?? options.disabledCells ?? new Set<DutyCellKey>();
  const activeAssignments = assignmentsOverride ?? options.assignments;
  const bannerTitle = sheetTitleOverride ?? copy.rosterTitle;
  const memberMap = new Map(options.members.map((m) => [m.id, m]));
  const headers = [
    copy.periodCol,
    ...options.weekdays.map((w) =>
      formatWeekdayWithDate(
        w,
        options.weekdayLabels[w] || String(w),
        week,
        options.startDate,
        options.locale
      )
    ),
  ];

  const colsXml = headers
    .map((_, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="18" customWidth="1"/>`)
    .join('');

  const bannerRow = buildBannerRowXml(bannerTitle, headers.length);
  const headerCells = headers
    .map((h, idx) => buildInlineStringCell(`${colLetter(idx)}2`, h, 2))
    .join('');
  const headerRow = `<row r="2" ht="28" customHeight="1">${headerCells}</row>`;

  const dataRows = options.slots.map((slot, rowIdx) => {
    const rowNum = rowIdx + 3;
    const slotText = formatSlotRowHeader(slot, copy);
    const slotStyle = rowIdx % 2 === 1 ? 9 : 3;
    const cellStyle = rowIdx % 2 === 1 ? 5 : 4;
    let maxLines = slot.subLabel ? 2 : 1;
    const dayCells = options.weekdays.map((w, dayIdx) => {
      const key = buildDutyCellKey(w, slot.key);
      const { text, disabled } = resolveCellDisplay(
        key,
        activeAssignments,
        memberMap,
        disabledSet,
        copy
      );
      if (text) {
        maxLines = Math.max(maxLines, text.split('\n').length);
      }
      return buildInlineStringCell(
        `${colLetter(dayIdx + 1)}${rowNum}`,
        text,
        disabled ? 6 : cellStyle
      );
    });
    const rowHeight = Math.max(36, maxLines * 19 + 12);
    const cells = [buildInlineStringCell(`A${rowNum}`, slotText, slotStyle), ...dayCells].join('');
    return `<row r="${rowNum}" ht="${rowHeight}" customHeight="1">${cells}</row>`;
  });

  const lastCol = colLetter(headers.length - 1);
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    buildPrintSheetPrXml(),
    buildGridSheetViewsXml(isFirstSheet),
    `<cols>${colsXml}</cols>`,
    `<sheetData>${bannerRow}${headerRow}${dataRows.join('')}</sheetData>`,
    `<mergeCells count="1"><mergeCell ref="A1:${lastCol}1"/></mergeCells>`,
    buildLandscapePageSetupXml(),
    '</worksheet>',
  ].join('');
}

function buildSummaryWorksheetXml(options: ExportDutyOptions, copy: DutyExportCopy): string {
  const rosters = options.weekRosters && options.weekRosters.length > 0 ? options.weekRosters : null;
  const shiftCounts: Record<string, number> = {};
  const freeCounts: Record<string, number> = {};
  const slotDetailMap = new Map<string, string[]>();
  for (const m of options.members) {
    shiftCounts[m.id] = 0;
    freeCounts[m.id] = 0;
    slotDetailMap.set(m.id, []);
  }

  if (rosters) {
    const multi = rosters.length > 1;
    for (const r of rosters) {
      const rDisabled = r.disabledCells ?? new Set<DutyCellKey>();
      const rShifts = computeMemberShiftCounts(options.members, r.assignments, rDisabled);
      const rFree = computeMemberFreeSlotCounts(
        options.members,
        options.slots,
        options.weekdays,
        [r.week],
        rDisabled
      );
      for (const m of options.members) {
        shiftCounts[m.id] += rShifts[m.id] || 0;
        freeCounts[m.id] += rFree[m.id] || 0;
      }
      const weekPrefix = multi ? copy.weekPrefix(r.week) : '';
      for (const w of options.weekdays) {
        for (const slot of options.slots) {
          const key = buildDutyCellKey(w, slot.key);
          if (rDisabled.has(key)) continue;
          for (const id of r.assignments[key] || []) {
            const list = slotDetailMap.get(id);
            if (list) {
              const dayName = options.weekdayLabels[w] || String(w);
              const secLabel = copy.slotLabelCompact(slot.label);
              list.push(`${weekPrefix}${dayName} ${secLabel}`);
            }
          }
        }
      }
    }
  } else {
    const disabledSet = options.disabledCells || new Set<DutyCellKey>();
    const singleShifts = computeMemberShiftCounts(options.members, options.assignments, disabledSet);
    const singleFree = computeMemberFreeSlotCounts(
      options.members,
      options.slots,
      options.weekdays,
      options.targetWeeks,
      disabledSet
    );
    for (const m of options.members) {
      shiftCounts[m.id] = singleShifts[m.id] || 0;
      freeCounts[m.id] = singleFree[m.id] || 0;
    }
    for (const w of options.weekdays) {
      for (const slot of options.slots) {
        const key = buildDutyCellKey(w, slot.key);
        if (disabledSet.has(key)) continue;
        for (const id of options.assignments[key] || []) {
          const list = slotDetailMap.get(id);
          if (list) {
            const dayName = options.weekdayLabels[w] || String(w);
            const secLabel = copy.slotLabelCompact(slot.label);
            list.push(`${dayName} ${secLabel}`);
          }
        }
      }
    }
  }

  const headers = copy.summaryHeaders;

  const colsXml = [18, 12, 14, 48]
    .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const bannerRow = buildBannerRowXml(copy.summaryTitle, 4);
  const headerCells = headers
    .map((h, idx) => buildInlineStringCell(`${colLetter(idx)}2`, h, 2))
    .join('');
  const headerRow = `<row r="2" ht="28" customHeight="1">${headerCells}</row>`;

  const sortedMembers = [...options.members].sort(
    (a, b) => (shiftCounts[b.id] || 0) - (shiftCounts[a.id] || 0) || a.name.localeCompare(b.name)
  );

  const dataRows = sortedMembers.map((m, idx) => {
    const rowNum = idx + 3;
    const shifts = shiftCounts[m.id] || 0;
    const frees = freeCounts[m.id] || 0;
    const details = (slotDetailMap.get(m.id) || []).join(copy.listSeparator) || '—';
    const centerStyle = idx % 2 === 1 ? 11 : 8;
    const detailStyle = idx % 2 === 1 ? 10 : 7;
    const cells = [
      buildInlineStringCell(`A${rowNum}`, m.name, centerStyle),
      buildNumericCell(`B${rowNum}`, shifts, centerStyle),
      buildNumericCell(`C${rowNum}`, frees, centerStyle),
      buildInlineStringCell(`D${rowNum}`, details, detailStyle),
    ].join('');
    return `<row r="${rowNum}" ht="26" customHeight="1">${cells}</row>`;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    buildPrintSheetPrXml(),
    `<cols>${colsXml}</cols>`,
    `<sheetData>${bannerRow}${headerRow}${dataRows.join('')}</sheetData>`,
    '<mergeCells count="1"><mergeCell ref="A1:D1"/></mergeCells>',
    buildLandscapePageSetupXml(),
    '</worksheet>',
  ].join('');
}

/**
 * Builds a multi-sheet OpenXML (.xlsx) workbook for the duty roster and member statistics.
 */
interface SheetSpec {
  name: string;
  xml: string;
}

function buildWorkbookBytesFromSheets(sheets: SheetSpec[]): Uint8Array<ArrayBuffer> {
  const worksheetOverrides = sheets
    .map(
      (_, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    worksheetOverrides,
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    '</Types>',
  ].join('');

  const rootRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>',
  ].join('');

  const stylesRelId = `rId${sheets.length + 1}`;
  const sheetRels = sheets
    .map(
      (_, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    )
    .join('');
  const workbookRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    sheetRels,
    `<Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    '</Relationships>',
  ].join('');

  const sheetNodes = sheets
    .map(
      (s, idx) =>
        `<sheet name="${escapeXml(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
    )
    .join('');
  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    `<sheets>${sheetNodes}</sheets>`,
    '</workbook>',
  ].join('');

  const zipEntries: ZipInputEntry[] = [
    { name: '[Content_Types].xml', data: encodeUtf8(contentTypesXml) },
    { name: '_rels/.rels', data: encodeUtf8(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encodeUtf8(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: encodeUtf8(workbookRelsXml) },
    { name: 'xl/styles.xml', data: encodeUtf8(buildStylesXml()) },
    ...sheets.map((s, idx) => ({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: encodeUtf8(s.xml),
    })),
  ];

  return createZipArchive(zipEntries);
}

function buildFreeTimeWorksheetXml(
  options: ExportDutyOptions,
  copy: DutyExportCopy,
  week: number,
  sheetTitleOverride?: string,
  isFirstSheet = false
): string {
  const bannerTitle = sheetTitleOverride ?? copy.freeTimeTitle;
  const headers = [
    copy.periodCol,
    ...options.weekdays.map((w) =>
      formatWeekdayWithDate(
        w,
        options.weekdayLabels[w] || String(w),
        week,
        options.startDate,
        options.locale
      )
    ),
  ];

  const colsXml = headers
    .map((_, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="18" customWidth="1"/>`)
    .join('');

  const bannerRow = buildBannerRowXml(bannerTitle, headers.length);
  const headerCells = headers
    .map((h, idx) => buildInlineStringCell(`${colLetter(idx)}2`, h, 2))
    .join('');
  const headerRow = `<row r="2" ht="28" customHeight="1">${headerCells}</row>`;

  const dataRows = options.slots.map((slot, rowIdx) => {
    const rowNum = rowIdx + 3;
    const slotText = formatSlotRowHeader(slot, copy);
    const slotStyle = rowIdx % 2 === 1 ? 9 : 3;
    const cellStyle = rowIdx % 2 === 1 ? 5 : 4;
    let maxLines = slot.subLabel ? 2 : 1;
    const dayCells = options.weekdays.map((w, dayIdx) => {
      const { free } = getCellAvailability(options.members, [week], w, slot.sections);
      const val = free.map((m) => m.name).join('\n');
      if (val) {
        maxLines = Math.max(maxLines, free.length);
      }
      return buildInlineStringCell(`${colLetter(dayIdx + 1)}${rowNum}`, val, cellStyle);
    });
    const rowHeight = Math.max(36, maxLines * 19 + 12);
    const cells = [buildInlineStringCell(`A${rowNum}`, slotText, slotStyle), ...dayCells].join('');
    return `<row r="${rowNum}" ht="${rowHeight}" customHeight="1">${cells}</row>`;
  });

  const lastCol = colLetter(headers.length - 1);
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    buildPrintSheetPrXml(),
    buildGridSheetViewsXml(isFirstSheet),
    `<cols>${colsXml}</cols>`,
    `<sheetData>${bannerRow}${headerRow}${dataRows.join('')}</sheetData>`,
    `<mergeCells count="1"><mergeCell ref="A1:${lastCol}1"/></mergeCells>`,
    buildLandscapePageSetupXml(),
    '</worksheet>',
  ].join('');
}

function buildFreeTimeSummaryWorksheetXml(
  options: ExportDutyOptions,
  copy: DutyExportCopy,
  weeks: ReadonlyArray<number>
): string {
  const importedMembers = options.members.filter((m) => m.source !== 'manual');
  const freeCounts: Record<string, number> = {};
  const slotDetailMap = new Map<string, string[]>();
  for (const m of importedMembers) {
    freeCounts[m.id] = 0;
    slotDetailMap.set(m.id, []);
  }

  const multi = weeks.length > 1;
  for (const w of weeks) {
    const weekPrefix = multi ? copy.weekPrefix(w) : '';
    for (const day of options.weekdays) {
      for (const slot of options.slots) {
        const { free } = getCellAvailability(importedMembers, [w], day, slot.sections);
        for (const m of free) {
          freeCounts[m.id] = (freeCounts[m.id] || 0) + 1;
          const list = slotDetailMap.get(m.id);
          if (list) {
            const dayName = options.weekdayLabels[day] || String(day);
            const secLabel = copy.slotLabelCompact(slot.label);
            list.push(`${weekPrefix}${dayName} ${secLabel}`);
          }
        }
      }
    }
  }

  const headers = copy.freeSummaryHeaders;
  const colsXml = [18, 14, 52]
    .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const bannerRow = buildBannerRowXml(copy.freeSummaryTitle, 3);
  const headerCells = headers
    .map((h, idx) => buildInlineStringCell(`${colLetter(idx)}2`, h, 2))
    .join('');
  const headerRow = `<row r="2" ht="28" customHeight="1">${headerCells}</row>`;

  const sortedMembers = [...importedMembers].sort(
    (a, b) => (freeCounts[b.id] || 0) - (freeCounts[a.id] || 0) || a.name.localeCompare(b.name)
  );

  const dataRows = sortedMembers.map((m, idx) => {
    const rowNum = idx + 3;
    const frees = freeCounts[m.id] || 0;
    const details = (slotDetailMap.get(m.id) || []).join(copy.listSeparator) || '—';
    const centerStyle = idx % 2 === 1 ? 11 : 8;
    const detailStyle = idx % 2 === 1 ? 10 : 7;
    const cells = [
      buildInlineStringCell(`A${rowNum}`, m.name, centerStyle),
      buildNumericCell(`B${rowNum}`, frees, centerStyle),
      buildInlineStringCell(`C${rowNum}`, details, detailStyle),
    ].join('');
    return `<row r="${rowNum}" ht="26" customHeight="1">${cells}</row>`;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    buildPrintSheetPrXml(),
    `<cols>${colsXml}</cols>`,
    `<sheetData>${bannerRow}${headerRow}${dataRows.join('')}</sheetData>`,
    '<mergeCells count="1"><mergeCell ref="A1:C1"/></mergeCells>',
    buildLandscapePageSetupXml(),
    '</worksheet>',
  ].join('');
}

export function buildDutyXlsxBytes(options: ExportDutyOptions): Uint8Array<ArrayBuffer> {
  const copy = getDutyExportCopy(options.locale);
  const multiRosters =
    options.weekRosters && options.weekRosters.length > 1 ? options.weekRosters : null;
  const fallbackWeek = options.targetWeeks[0] || 1;

  const sheets: SheetSpec[] = [];
  if (multiRosters) {
    multiRosters.forEach((r, idx) => {
      sheets.push({
        name: copy.weekSheet(r.week),
        xml: buildRosterWorksheetXml(
          options,
          copy,
          r.week,
          r.assignments,
          r.disabledCells,
          copy.rosterWeekBanner(r.week),
          idx === 0
        ),
      });
    });
  } else {
    const singleRoster =
      options.weekRosters && options.weekRosters.length === 1 ? options.weekRosters[0] : null;
    const week = singleRoster?.week ?? fallbackWeek;
    sheets.push({
      name: copy.rosterSheet,
      xml: buildRosterWorksheetXml(
        options,
        copy,
        week,
        singleRoster?.assignments,
        singleRoster?.disabledCells,
        copy.rosterWeekBanner(week),
        true
      ),
    });
  }
  sheets.push({
    name: copy.summarySheet,
    xml: buildSummaryWorksheetXml(options, copy),
  });

  return buildWorkbookBytesFromSheets(sheets);
}

/**
 * Builds an OpenXML (.xlsx) workbook listing all free members per time slot and member statistics.
 */
export function buildDutyFreeTimeXlsxBytes(options: ExportDutyOptions): Uint8Array<ArrayBuffer> {
  const copy = getDutyExportCopy(options.locale);
  const weeks = options.targetWeeks.length > 0 ? options.targetWeeks : [1];

  const sheets: SheetSpec[] = [];
  if (weeks.length > 1) {
    weeks.forEach((w, idx) => {
      sheets.push({
        name: copy.weekSheet(w),
        xml: buildFreeTimeWorksheetXml(
          options,
          copy,
          w,
          copy.freeTimeWeekBanner(w),
          idx === 0
        ),
      });
    });
  } else {
    const w = weeks[0];
    sheets.push({
      name: copy.freeTimeSheet,
      xml: buildFreeTimeWorksheetXml(options, copy, w, copy.freeTimeWeekBanner(w), true),
    });
  }
  sheets.push({
    name: copy.freeSummarySheet,
    xml: buildFreeTimeSummaryWorksheetXml(options, copy, weeks),
  });

  return buildWorkbookBytesFromSheets(sheets);
}



export function exportDutyXlsx(options: ExportDutyOptions, delayMs = 0): Promise<boolean> {
  if (!options.members.length) return Promise.resolve(false);
  const filename = `${sanitizeFilePart(options.title) || 'duty_schedule'}.xlsx`;
  const bytes = buildDutyXlsxBytes(options);
  return triggerBlobDownload(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename,
    delayMs
  );
}

export function exportDutyFreeTimeXlsx(options: ExportDutyOptions, delayMs = 0): Promise<boolean> {
  if (!options.members.length) return Promise.resolve(false);
  const filename = `${sanitizeFilePart(options.title) || 'free_time'}.xlsx`;
  const bytes = buildDutyFreeTimeXlsxBytes(options);
  return triggerBlobDownload(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename,
    delayMs
  );
}
