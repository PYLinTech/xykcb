import { describe, expect, it } from 'vitest';
import {
  calculateDisplacementProfile,
  clampBezelWidth,
  generateOpticalMaps,
  getSurfaceHeightFn,
  lerp,
  rubberBand,
} from '@/components/liquid-glass/opticalEngine';

describe('opticalEngine', () => {
  it('enforces asymptotic rubberBand bounds strictly below maxOvershoot', () => {
    expect(rubberBand(0, 4.5, 36)).toBe(0);
    expect(rubberBand(-10, 4.5, 36)).toBe(0);

    const small = rubberBand(10, 4.5, 36);
    const medium = rubberBand(80, 4.5, 36);
    const extreme = rubberBand(100000, 4.5, 36);

    expect(small).toBeGreaterThan(0);
    expect(medium).toBeGreaterThan(small);
    expect(extreme).toBeGreaterThan(medium);
    expect(extreme).toBeLessThan(4.5);

    // Switch overshoot must stay under 1.95
    expect(rubberBand(5000, 0.08, 1.8) * 24.4).toBeLessThan(1.96);
  });

  it('clamps bezelWidth strictly less than corner radius', () => {
    expect(clampBezelWidth(20, 23)).toBe(20);
    expect(clampBezelWidth(22, 18)).toBe(17.5);
    expect(clampBezelWidth(16, 18)).toBe(16);
    expect(clampBezelWidth(0, 10)).toBe(0.5);
  });

  it('computes finite Snell refraction displacement profiles for all surfaces', () => {
    const surfaces = ['convex_circle', 'convex_squircle', 'concave', 'lip'] as const;
    for (const s of surfaces) {
      const profile = calculateDisplacementProfile(100, 16, getSurfaceHeightFn(s), 1.45, 64);
      expect(profile).toHaveLength(64);
      expect(profile.every((v) => Number.isFinite(v))).toBe(true);
    }
  });

  it('reuses cached optical maps cleanly', () => {
    const cfg = {
      width: 54,
      height: 36,
      radius: 18,
      bezelWidth: 16,
      glassThickness: 30,
      refractiveIndex: 1.45,
      bezelType: 'convex_squircle' as const,
      quality: 1,
    };
    const first = generateOpticalMaps(cfg);
    const second = generateOpticalMaps({ ...cfg });
    expect(second).toBe(first);
    expect(first.maxDisplacement).toBeGreaterThan(0);
  });

  it('handles odd dimensions with fractional DPR without out-of-bounds errors', () => {
    const res = generateOpticalMaps({
      width: 55,
      height: 37,
      radius: 18,
      bezelWidth: 16,
      glassThickness: 30,
      refractiveIndex: 1.45,
      bezelType: 'convex_squircle',
      quality: 1.5,
    });
    expect(res.maxDisplacement).toBeGreaterThan(0);
    expect(Number.isFinite(res.maxDisplacement)).toBe(true);
  });

  it('interpolates linearly via lerp', () => {
    expect(lerp(10, 20, 0)).toBe(10);
    expect(lerp(10, 20, 1)).toBe(20);
    expect(lerp(10, 20, 0.25)).toBe(12.5);
  });
});
