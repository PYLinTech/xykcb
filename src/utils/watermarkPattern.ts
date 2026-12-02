interface WatermarkPatternOptions {
  text: string;
  color: string;
  fontFamily: string;
  fontSize?: number;
  fontWeight?: string | number;
  angleDeg?: number;
  maxLineWidth?: number;
  maxLines?: number;
  gapX?: number;
  gapY?: number;
  minTileWidth?: number;
  minTileHeight?: number;
  lineHeightRatio?: number;
  dpr?: number;
  forceSvg?: boolean;
}

export interface WatermarkPatternResult {
  url: string;
  width: number;
  height: number;
  lines: string[];
  tileWidth: number;
  tileHeight: number;
}

const WIDE_CHAR_RE = /[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef\u3000-\u303f]/;

/** Estimate single-line pixel width when Canvas 2D text measurement is unavailable. */
export function estimateTextWidth(text: string, fontSize: number, letterSpacing = 0): number {
  const chars = Array.from(text);
  if (chars.length === 0) return 0;
  let width = 0;
  for (const ch of chars) {
    width += WIDE_CHAR_RE.test(ch) ? fontSize : fontSize * 0.58;
  }
  if (chars.length > 1) {
    width += (chars.length - 1) * letterSpacing;
  }
  return width;
}

function truncateLineToWidth(
  chars: string[],
  maxLineWidth: number,
  measure: (text: string) => number
): string {
  const ellipsis = '…';
  if (chars.length === 0) return ellipsis;
  let end = chars.length;
  while (end > 0) {
    const candidate = `${chars.slice(0, end).join('').trimEnd()}${ellipsis}`;
    if (measure(candidate) <= maxLineWidth) return candidate;
    end -= 1;
  }
  return ellipsis;
}

/**
 * Wrap watermark copy into up to `maxLines` lines constrained to `maxLineWidth`,
 * truncating overflowing tail text cleanly with an ellipsis.
 */
export function wrapWatermarkLines(
  text: string,
  maxLineWidth: number,
  maxLines: number,
  measure: (text: string) => number
): string[] {
  const normalized = text.trim().replace(/\s+/g, ' ');
  if (!normalized) return [''];
  if (measure(normalized) <= maxLineWidth) return [normalized];

  const chars = Array.from(normalized);
  if (maxLines <= 1) {
    return [truncateLineToWidth(chars, maxLineWidth, measure)];
  }

  const lines: string[] = [];
  let start = 0;

  while (start < chars.length && lines.length < maxLines) {
    while (start < chars.length && chars[start] === ' ') start += 1;
    if (start >= chars.length) break;

    const isLastLine = lines.length === maxLines - 1;
    if (isLastLine) {
      const rest = chars.slice(start);
      const restStr = rest.join('').trimEnd();
      lines.push(
        measure(restStr) <= maxLineWidth ? restStr : truncateLineToWidth(rest, maxLineWidth, measure)
      );
      break;
    }

    let end = start;
    let lastSpace = -1;
    while (end < chars.length) {
      if (chars[end] === ' ') lastSpace = end;
      const slice = chars.slice(start, end + 1).join('');
      if (measure(slice) > maxLineWidth) break;
      end += 1;
    }

    if (end === start) {
      end = start + 1;
    } else if (end < chars.length && lastSpace > start) {
      end = lastSpace;
    }

    lines.push(chars.slice(start, end).join('').trimEnd());
    start = end;
  }

  return lines.length > 0 ? lines : [normalized];
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function createMeasureContext(
  fontSpec: string,
  letterSpacing: number
): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return null;
  }
  if (!ctx) return null;
  ctx.font = fontSpec;
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
      `${letterSpacing.toFixed(2)}px`;
  }
  return ctx;
}

function buildSvgDataUrl(params: {
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  lines: string[];
  lineHeight: number;
  fontSize: number;
  fontWeight: string | number;
  fontFamily: string;
  color: string;
  angleDeg: number;
  letterSpacing: number;
}): string {
  const {
    width,
    height,
    tileWidth,
    tileHeight,
    lines,
    lineHeight,
    fontSize,
    fontWeight,
    fontFamily,
    color,
    angleDeg,
    letterSpacing,
  } = params;
  const startY = -((lines.length - 1) * lineHeight) / 2;
  const textContent = lines
    .map((line, i) => {
      const y = (startY + i * lineHeight).toFixed(2);
      return `<tspan x="0" y="${y}">${escapeXml(line)}</tspan>`;
    })
    .join('');

  const stamps: Array<[number, number]> = [
    [tileWidth * 0.5, tileHeight * 0.5],
    [0, tileHeight * 1.5],
    [tileWidth, tileHeight * 1.5],
  ];

  const stampGroups = stamps
    .map(
      ([cx, cy]) =>
        `<g transform="translate(${cx.toFixed(2)} ${cy.toFixed(2)}) rotate(${angleDeg})">` +
        `<text text-anchor="middle" dominant-baseline="central" fill="${escapeXml(color)}" ` +
        `font-family="${escapeXml(fontFamily)}" font-size="${fontSize}" ` +
        `font-weight="${escapeXml(String(fontWeight))}" letter-spacing="${letterSpacing.toFixed(2)}px">` +
        `${textContent}</text></g>`
    )
    .join('');

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `${stampGroups}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Generate a seamless 2-row brick-staggered repeating watermark tile adapted to text length.
 * Uses Retina Canvas 2D PNG in browsers for crisp custom webfont rendering, with SVG data-URI fallback.
 */
export function buildWatermarkPattern(options: WatermarkPatternOptions): WatermarkPatternResult {
  const fontSize = options.fontSize ?? 12;
  const fontWeight = options.fontWeight ?? 500;
  const angleDeg = options.angleDeg ?? -22;
  const maxLineWidth = options.maxLineWidth ?? 168;
  const maxLines = options.maxLines ?? 2;
  const gapX = options.gapX ?? 48;
  const gapY = options.gapY ?? 38;
  const minTileWidth = options.minTileWidth ?? 128;
  const minTileHeight = options.minTileHeight ?? 74;
  const lineHeightRatio = options.lineHeightRatio ?? 1.28;
  const letterSpacing = fontSize * 0.04;
  const fontFamily = options.fontFamily || 'sans-serif';
  const fontSpec = `${fontWeight} ${fontSize}px ${fontFamily}`;

  const measureCtx = options.forceSvg ? null : createMeasureContext(fontSpec, letterSpacing);
  const measure = (s: string): number => {
    if (!s) return 0;
    if (measureCtx) {
      const measured = measureCtx.measureText(s).width;
      return 'letterSpacing' in measureCtx || s.length <= 1
        ? measured
        : measured + (s.length - 1) * letterSpacing;
    }
    return estimateTextWidth(s, fontSize, letterSpacing);
  };

  const lines = wrapWatermarkLines(options.text, maxLineWidth, maxLines, measure);
  const blockWidth = Math.max(1, ...lines.map((line) => measure(line)));
  const lineHeight = fontSize * lineHeightRatio;
  const blockHeight = lines.length * lineHeight;

  const rad = (Math.abs(angleDeg) * Math.PI) / 180;
  const rotW = blockWidth * Math.cos(rad) + blockHeight * Math.sin(rad);
  const rotH = blockWidth * Math.sin(rad) + blockHeight * Math.cos(rad);

  const tileWidth = Math.max(minTileWidth, Math.ceil(rotW + gapX));
  const tileHeight = Math.max(minTileHeight, Math.ceil(rotH + gapY));
  const width = tileWidth;
  const height = tileHeight * 2;

  const dpr = Math.min(options.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1), 2);

  if (!options.forceSvg && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (ctx) {
      ctx.scale(dpr, dpr);
      ctx.font = fontSpec;
      ctx.fillStyle = options.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if ('letterSpacing' in ctx) {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
          `${letterSpacing.toFixed(2)}px`;
      }

      const angleRad = (angleDeg * Math.PI) / 180;
      const startY = -((lines.length - 1) * lineHeight) / 2;
      const stamps: Array<[number, number]> = [
        [tileWidth * 0.5, tileHeight * 0.5],
        [0, tileHeight * 1.5],
        [tileWidth, tileHeight * 1.5],
      ];

      for (const [cx, cy] of stamps) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angleRad);
        for (let i = 0; i < lines.length; i++) {
          ctx.fillText(lines[i], 0, startY + i * lineHeight);
        }
        ctx.restore();
      }

      const url = canvas.toDataURL('image/png');
      if (url.startsWith('data:image/png')) {
        return { url, width, height, lines, tileWidth, tileHeight };
      }
    }
  }

  const url = buildSvgDataUrl({
    width,
    height,
    tileWidth,
    tileHeight,
    lines,
    lineHeight,
    fontSize,
    fontWeight,
    fontFamily,
    color: options.color,
    angleDeg,
    letterSpacing,
  });

  return { url, width, height, lines, tileWidth, tileHeight };
}
