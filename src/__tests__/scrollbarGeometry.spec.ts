import { describe, expect, it } from 'vitest';
import { computeScrollRatio, resolveEffectiveMaxScroll } from '@/utils/scrollbarGeometry';

describe('scrollbarGeometry', () => {
  it('reaches scrollRatio 1 cleanly for tiny subpixel overflow at dpr 1 and dpr 2', () => {
    const maxAtDpr1 = resolveEffectiveMaxScroll({
      domMaxScroll: 2,
      geomMaxScroll: 1.2,
      dpr: 1,
    });
    expect(maxAtDpr1).toBe(1);
    expect(computeScrollRatio(1.0, maxAtDpr1)).toBe(1);

    const maxAtDpr2 = resolveEffectiveMaxScroll({
      domMaxScroll: 2,
      geomMaxScroll: 1.2,
      dpr: 2,
    });
    expect(maxAtDpr2).toBe(1);
    expect(computeScrollRatio(1.0, maxAtDpr2)).toBe(1);
  });

  it('reaches scrollRatio 1 for Retina half-pixel overflow on desktop sidebars', () => {
    const maxScroll = resolveEffectiveMaxScroll({
      domMaxScroll: 227,
      geomMaxScroll: 226.5,
      dpr: 2,
    });
    expect(maxScroll).toBe(226.5);
    expect(computeScrollRatio(226.5, maxScroll)).toBe(1);
  });

  it('falls back to domMaxScroll when overflowing grandchildren exceed direct child geometry', () => {
    const maxScroll = resolveEffectiveMaxScroll({
      domMaxScroll: 300,
      geomMaxScroll: 10,
      dpr: 2,
    });
    expect(maxScroll).toBe(300);
    expect(computeScrollRatio(150, maxScroll)).toBe(0.5);
  });

  it('prefers browser-observed clampedMaxScroll when lower than quantized maxScroll', () => {
    const maxScroll = resolveEffectiveMaxScroll({
      domMaxScroll: 3,
      geomMaxScroll: 2.5,
      dpr: 2,
      clampedMaxScroll: 2.0,
    });
    expect(maxScroll).toBe(2.0);
    expect(computeScrollRatio(2.0, maxScroll)).toBe(1);
  });
});
