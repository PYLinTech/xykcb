/**
 * Center a target element vertically within its scroll container, clamping to [0, maxScroll].
 * Prefers offsetParent geometry so CSS entrance transforms (e.g. scale) do not skew measurements.
 */
export function centerChildInScrollContainer(
  container: HTMLElement | null | undefined,
  target: HTMLElement | null | undefined
): void {
  if (!container || !target) return;
  const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
  if (maxScroll <= 0) {
    container.scrollTop = 0;
    return;
  }

  let relativeTop: number;
  if (target.offsetParent === container) {
    relativeTop = target.offsetTop;
  } else if (target.offsetParent && target.offsetParent === container.offsetParent) {
    relativeTop = target.offsetTop - container.offsetTop;
  } else {
    relativeTop =
      target.getBoundingClientRect().top -
      container.getBoundingClientRect().top +
      container.scrollTop;
  }

  const targetTop = relativeTop - (container.clientHeight - target.offsetHeight) / 2;
  container.scrollTop = Math.min(maxScroll, Math.max(0, Math.round(targetTop)));
}
