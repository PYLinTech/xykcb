interface ResolveMaxScrollParams {
  domMaxScroll: number;
  geomMaxScroll: number | null;
  dpr: number;
  clampedMaxScroll?: number | null;
}

/**
 * Resolve effective max scroll distance in CSS pixels.
 * Prefers child bounding-box geometry over integer-rounded `scrollSize - clientSize`
 * when within DOM rounding tolerance, quantizes to device pixels, and honors any
 * browser-clamped ceiling observed during scrolling.
 */
export function resolveEffectiveMaxScroll(params: ResolveMaxScrollParams): number {
  const domMax = Math.max(0, params.domMaxScroll);
  const useGeom =
    params.geomMaxScroll !== null &&
    Number.isFinite(params.geomMaxScroll) &&
    Math.abs(params.geomMaxScroll - domMax) <= 2;
  const exactMax = useGeom ? Math.max(0, params.geomMaxScroll!) : domMax;
  const safeDpr = Math.max(1, Number.isFinite(params.dpr) && params.dpr > 0 ? params.dpr : 1);
  const quantized = Math.floor((exactMax + 1e-4) * safeDpr) / safeDpr;
  const resolved = quantized > 0 ? quantized : exactMax;

  if (
    params.clampedMaxScroll !== undefined &&
    params.clampedMaxScroll !== null &&
    Number.isFinite(params.clampedMaxScroll) &&
    params.clampedMaxScroll > 0 &&
    params.clampedMaxScroll < resolved
  ) {
    return params.clampedMaxScroll;
  }
  return resolved;
}

/**
 * Compute normalized [0, 1] scroll thumb progress, snapping cleanly to 1 at the end.
 */
export function computeScrollRatio(scrollPos: number, maxScroll: number): number {
  if (maxScroll <= 0) return 0;
  if (scrollPos >= maxScroll - 0.05) return 1;
  return Math.min(1, Math.max(0, scrollPos / maxScroll));
}
