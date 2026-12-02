import { describe, expect, it } from 'vitest';
import {
  buildWatermarkPattern,
  estimateTextWidth,
  wrapWatermarkLines,
} from '@/utils/watermarkPattern';

describe('watermarkPattern', () => {
  it('applies minimum spacing floor for short watermark strings', () => {
    const result = buildWatermarkPattern({
      text: '小雨',
      color: '#0f172a',
      fontFamily: 'sans-serif',
      forceSvg: true,
    });

    expect(result.lines).toEqual(['小雨']);
    expect(result.tileWidth).toBeGreaterThanOrEqual(128);
    expect(result.tileHeight).toBeGreaterThanOrEqual(74);
    expect(result.width).toBe(result.tileWidth);
    expect(result.height).toBe(result.tileHeight * 2);
  });

  it('produces a brick-staggered 2-row pattern for standard mixed text', () => {
    const result = buildWatermarkPattern({
      text: '软件2301 罗振宇',
      color: 'rgb(15, 23, 42)',
      fontFamily: 'sans-serif',
      forceSvg: true,
    });

    expect(result.lines).toEqual(['软件2301 罗振宇']);
    expect(result.width).toBe(result.tileWidth);
    expect(result.height).toBe(result.tileHeight * 2);
    expect(result.url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);

    const decoded = decodeURIComponent(result.url.replace('data:image/svg+xml;charset=utf-8,', ''));
    const halfX = (result.tileWidth * 0.5).toFixed(2);
    const row0Y = (result.tileHeight * 0.5).toFixed(2);
    const row1Y = (result.tileHeight * 1.5).toFixed(2);
    const fullW = result.tileWidth.toFixed(2);

    expect(decoded).toContain(`translate(${halfX} ${row0Y}) rotate(-22)`);
    expect(decoded).toContain(`translate(0.00 ${row1Y}) rotate(-22)`);
    expect(decoded).toContain(`translate(${fullW} ${row1Y}) rotate(-22)`);
  });

  it('wraps long text into at most 2 lines and truncates overflow with an ellipsis', () => {
    const longText =
      '软件工程2301班 张三李四 2026-2027学年第一学期专属防盗水印超长文本测试';
    const result = buildWatermarkPattern({
      text: longText,
      color: '#0f172a',
      fontFamily: 'sans-serif',
      maxLineWidth: 150,
      maxLines: 2,
      forceSvg: true,
    });

    expect(result.lines).toHaveLength(2);
    expect(result.lines[1].endsWith('…')).toBe(true);
    expect(result.tileWidth).toBeGreaterThan(128);
    expect(result.tileHeight).toBeGreaterThan(74);

    const wrapped = wrapWatermarkLines('Alpha Beta Gamma Delta', 90, 2, (s) =>
      estimateTextWidth(s, 12, 0.48)
    );
    expect(wrapped).toHaveLength(2);
    expect(wrapped[0]).toBe('Alpha Beta');
  });

  it('escapes XML special characters safely in SVG fallback output', () => {
    const result = buildWatermarkPattern({
      text: 'A&B <C> "D" \'E\'',
      color: '#1e293b',
      fontFamily: '"Inter", sans-serif',
      forceSvg: true,
    });

    const decoded = decodeURIComponent(result.url.replace('data:image/svg+xml;charset=utf-8,', ''));
    expect(decoded).toContain('A&amp;B &lt;C&gt; &quot;D&quot; &apos;E&apos;');
    expect(decoded).not.toContain('<C>');
  });
});
