<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, reactive, watch } from 'vue';
import { useRoute } from 'vue-router';
import { computeScrollRatio, resolveEffectiveMaxScroll } from '@/utils/scrollbarGeometry';

type ScrollAxis = 'y' | 'x';

interface AxisMetrics {
  available: boolean;
  visible: boolean;
  hovered: boolean;
  dragging: boolean;
  trackTop: number;
  trackLeft: number;
  trackLength: number;
  thumbOffset: number;
  thumbLength: number;
  maxScroll: number;
  maxThumbTravel: number;
  clampedMaxScroll?: number;
  clampedKey?: string;
  hideTimer?: number;
}

interface TrackedEntry {
  id: number;
  el: HTMLElement;
  isPage: boolean;
  isRtl: boolean;
  y: AxisMetrics;
  x: AxisMetrics;
  pruneTimer?: number;
  observedNodes: Set<Element>;
}

interface DragState {
  entry: TrackedEntry;
  axis: ScrollAxis;
  trackEl: HTMLElement;
  pointerId: number;
  startClient: number;
  startScroll: number;
  maxScroll: number;
  maxThumbTravel: number;
}

const MIN_THUMB = 36;
const MAX_THUMB = 140;
const PAGE_TRACK_THICKNESS = 14;
const NON_PAGE_TRACK_THICKNESS = 11;
const PAGE_TRACK_INSET = 6;
const NON_PAGE_TRACK_INSET = 4;
const PROXIMITY_PX = 28;
const SCROLL_HIDE_MS = 950;
const HOVER_HIDE_MS = 650;
const CLICK_FLASH_MS = 950;
const PAGE_FLASH_MS = 1000;
const PRUNE_DELAY_MS = 320;

const PAGE_SCROLL_SELECTORS =
  '.surface-main, .surface-side, .schedule-scroll-body, .subpage-scroll-body, .mine-shell, .mine-nav-side, .login-layout';
const NON_PAGE_SCROLL_SELECTORS =
  '.dropdown-scroll, .school-dropdown-menu, .drawer-body, .dialog-tab-add, .dialog-tab-manage, .local-terms-modal-body, .local-term-editor-body, .manual-dlg-body, .legal-dialog-body';
const ANIMATING_ANCESTOR_SELECTOR =
  '.dropdown-enter-active, .dropdown-leave-active, .drawer-enter-active, .drawer-leave-active, .confirm-enter-active, .confirm-leave-active, .custom-modal-enter-active, .custom-modal-leave-active, .manual-dlg-enter-active, .manual-dlg-leave-active, .profile-modal-enter-active, .profile-modal-leave-active, .calendar-pop-enter-active, .calendar-pop-leave-active, .route-mask-fade-enter-active, .route-mask-fade-leave-active, .tab-switch-next-enter-active, .tab-switch-next-leave-active, .tab-switch-prev-enter-active, .tab-switch-prev-leave-active';

function isOverlayTransitionRunning(): boolean {
  return typeof document !== 'undefined' && Boolean(document.querySelector('.theme-transition-overlay'));
}

const route = useRoute();
const entries = reactive<TrackedEntry[]>([]);
const elToEntry = new Map<HTMLElement, TrackedEntry>();

let nextEntryId = 1;
let resizeObserver: ResizeObserver | null = null;
let bodyMutationObserver: MutationObserver | null = null;
let dirMutationObserver: MutationObserver | null = null;
let dragState: DragState | null = null;
let prevBodyUserSelect = '';
let moveRafId: number | undefined;
let refreshRafId: number | undefined;
let routeSyncRafId: number | undefined;
let clickRafId: number | undefined;
let scrollRafId: number | undefined;
let unmounted = false;
const pendingScrollTargets = new Set<HTMLElement>();
let lastPointerX = -1;
let lastPointerY = -1;
let lastPointerTarget: EventTarget | null = null;

function createAxisMetrics(): AxisMetrics {
  return {
    available: false,
    visible: false,
    hovered: false,
    dragging: false,
    trackTop: 0,
    trackLeft: 0,
    trackLength: 0,
    thumbOffset: 0,
    thumbLength: MIN_THUMB,
    maxScroll: 0,
    maxThumbTravel: 0,
  };
}

function clearAxisTimer(metrics: AxisMetrics): void {
  if (metrics.hideTimer !== undefined && typeof window !== 'undefined') {
    window.clearTimeout(metrics.hideTimer);
  }
  metrics.hideTimer = undefined;
}

function clearPruneTimer(entry: TrackedEntry): void {
  if (entry.pruneTimer !== undefined && typeof window !== 'undefined') {
    window.clearTimeout(entry.pruneTimer);
  }
  entry.pruneTimer = undefined;
}

function resetAxisUnavailable(entry: TrackedEntry, axis: ScrollAxis): void {
  if (dragState?.entry === entry && dragState.axis === axis) {
    onDragEnd();
  }
  const metrics = entry[axis];
  clearAxisTimer(metrics);
  metrics.available = false;
  metrics.visible = false;
  metrics.hovered = false;
  metrics.dragging = false;
  metrics.clampedMaxScroll = undefined;
  metrics.clampedKey = undefined;
}

function isScrollableOverflow(val: string): boolean {
  return val === 'auto' || val === 'scroll' || val === 'overlay';
}

function isPageScrollContainer(el: HTMLElement): boolean {
  return el.matches(PAGE_SCROLL_SELECTORS);
}

function isElementScrollableAxis(
  el: HTMLElement,
  axis: ScrollAxis,
  computedStyle?: CSSStyleDeclaration
): boolean {
  if (!el.isConnected || el === document.documentElement || el === document.body) {
    return false;
  }
  if (el.closest('.custom-scrollbar-layer') || el.closest(ANIMATING_ANCESTOR_SELECTOR)) {
    return false;
  }
  if (el.hasAttribute('data-no-scrollbar')) {
    return false;
  }
  const style = computedStyle ?? window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') {
    return false;
  }
  if (axis === 'y') {
    return (
      isScrollableOverflow(style.overflowY) &&
      el.clientHeight >= 32 &&
      el.scrollHeight > el.clientHeight + 1
    );
  }
  return (
    isScrollableOverflow(style.overflowX) &&
    el.clientWidth >= 32 &&
    el.scrollWidth > el.clientWidth + 1
  );
}

function getElementScrollableAxes(el: HTMLElement): { canY: boolean; canX: boolean } {
  if (!el.isConnected || el === document.documentElement || el === document.body) {
    return { canY: false, canX: false };
  }
  const style = window.getComputedStyle(el);
  return {
    canY: isElementScrollableAxis(el, 'y', style),
    canX: isElementScrollableAxis(el, 'x', style),
  };
}

function findScrollableAncestor(
  startNode: EventTarget | null,
  axis?: ScrollAxis
): HTMLElement | null {
  let node: HTMLElement | null = startNode instanceof HTMLElement ? startNode : null;
  if (!node && startNode instanceof Node) {
    node = startNode.parentElement;
  }
  if (node?.closest('.custom-scrollbar-layer')) {
    return null;
  }
  while (node && node !== document.body && node !== document.documentElement) {
    if (axis) {
      if (isElementScrollableAxis(node, axis)) return node;
    } else {
      const { canY, canX } = getElementScrollableAxes(node);
      if (canY || canX) return node;
    }
    node = node.parentElement;
  }
  return null;
}

function isOccluded(el: HTMLElement, rect: DOMRect, isRtl: boolean): boolean {
  if (typeof document.elementFromPoint !== 'function') return false;
  const sampleX = isRtl
    ? Math.min(rect.right - 4, rect.left + 16)
    : Math.max(rect.left + 4, rect.right - 16);
  const sampleY = rect.top + Math.min(rect.height / 2, Math.max(20, rect.height * 0.35));
  if (
    sampleX < 0 ||
    sampleY < 0 ||
    sampleX >= window.innerWidth ||
    sampleY >= window.innerHeight
  ) {
    return false;
  }
  const hit = document.elementFromPoint(sampleX, sampleY);
  if (!hit) return false;
  if (hit.closest('.custom-scrollbar-layer')) return false;
  return hit !== el && !el.contains(hit);
}

function measureGeomMaxScroll(
  el: HTMLElement,
  rect: DOMRect,
  style: CSSStyleDeclaration,
  axis: ScrollAxis,
  scrollPos: number
): number | null {
  if (axis === 'x' && style.direction === 'rtl') {
    return null;
  }
  const borderStart =
    (axis === 'y' ? parseFloat(style.borderTopWidth) : parseFloat(style.borderLeftWidth)) || 0;
  const paddingEnd =
    (axis === 'y' ? parseFloat(style.paddingBottom) : parseFloat(style.paddingRight)) || 0;
  const clientSize = axis === 'y' ? el.clientHeight : el.clientWidth;
  const innerEnd = (axis === 'y' ? rect.top : rect.left) + borderStart + clientSize;

  let maxChildEdge = -Infinity;
  for (let i = 0; i < el.children.length; i++) {
    const child = el.children[i];
    const childStyle = window.getComputedStyle(child);
    if (
      childStyle.display === 'none' ||
      childStyle.position === 'absolute' ||
      childStyle.position === 'fixed'
    ) {
      continue;
    }
    const childRect = child.getBoundingClientRect();
    const childMarginEnd =
      (axis === 'y'
        ? parseFloat(childStyle.marginBottom)
        : parseFloat(childStyle.marginRight)) || 0;
    const edge = (axis === 'y' ? childRect.bottom : childRect.right) + childMarginEnd;
    if (edge > maxChildEdge) {
      maxChildEdge = edge;
    }
  }

  if (maxChildEdge === -Infinity) {
    return null;
  }
  return Math.max(0, scrollPos + (maxChildEdge + paddingEnd - innerEnd));
}

function computeAxisGeometry(
  el: HTMLElement,
  rect: DOMRect,
  style: CSSStyleDeclaration,
  isPage: boolean,
  isRtl: boolean,
  axis: ScrollAxis,
  canY: boolean,
  canX: boolean,
  clientSize: number,
  scrollSize: number,
  scrollPos: number,
  clampedMaxScroll?: number
): Omit<
  AxisMetrics,
  'visible' | 'hovered' | 'dragging' | 'hideTimer' | 'clampedMaxScroll' | 'clampedKey'
> | null {
  const thickness = isPage ? PAGE_TRACK_THICKNESS : NON_PAGE_TRACK_THICKNESS;
  const inset = isPage ? PAGE_TRACK_INSET : NON_PAGE_TRACK_INSET;
  const borderTop = parseFloat(style.borderTopWidth) || 0;
  const borderRight = parseFloat(style.borderRightWidth) || 0;
  const borderBottom = parseFloat(style.borderBottomWidth) || 0;
  const borderLeft = parseFloat(style.borderLeftWidth) || 0;

  const crossReserved = (axis === 'y' ? canX : canY) ? thickness : 0;
  const totalSpan =
    axis === 'y' ? rect.height - borderTop - borderBottom : rect.width - borderLeft - borderRight;
  const trackLength = Math.max(0, totalSpan - inset * 2 - crossReserved);
  if (trackLength < 16 || scrollSize <= clientSize + 1) {
    return null;
  }

  const effectiveScrollPos = isRtl && axis === 'x' ? Math.abs(scrollPos) : scrollPos;
  const geomMaxScroll = measureGeomMaxScroll(el, rect, style, axis, effectiveScrollPos);
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const maxScroll = resolveEffectiveMaxScroll({
    domMaxScroll: scrollSize - clientSize,
    geomMaxScroll,
    dpr,
    clampedMaxScroll,
  });
  if (maxScroll < 1) {
    return null;
  }

  const rawThumb = (clientSize / scrollSize) * trackLength;
  const minThumb = Math.min(MIN_THUMB, trackLength * 0.45);
  const maxThumb = Math.max(minThumb, Math.min(MAX_THUMB, trackLength * 0.5));
  const thumbLength = Math.max(minThumb, Math.min(maxThumb, rawThumb));
  const maxThumbTravel = Math.max(0, trackLength - thumbLength);
  const scrollRatio = computeScrollRatio(effectiveScrollPos, maxScroll);
  const thumbOffset =
    isRtl && axis === 'x' ? (1 - scrollRatio) * maxThumbTravel : scrollRatio * maxThumbTravel;

  return {
    available: true,
    trackTop:
      axis === 'y' ? rect.top + borderTop + inset : rect.bottom - borderBottom - thickness,
    trackLeft:
      axis === 'y'
        ? isRtl
          ? rect.left + borderLeft
          : rect.right - borderRight - thickness
        : rect.left + borderLeft + inset + (canY && isRtl ? thickness : 0),
    trackLength,
    thumbLength,
    thumbOffset,
    maxScroll,
    maxThumbTravel,
  };
}

function syncObservedNodes(entry: TrackedEntry): void {
  if (!resizeObserver || !entry.el.isConnected) return;
  const nextNodes = new Set<Element>([entry.el, ...Array.from(entry.el.children)]);
  for (const existing of entry.observedNodes) {
    if (!nextNodes.has(existing)) {
      resizeObserver.unobserve(existing);
      entry.observedNodes.delete(existing);
    }
  }
  for (const node of nextNodes) {
    if (!entry.observedNodes.has(node)) {
      resizeObserver.observe(node);
      entry.observedNodes.add(node);
    }
  }
}

function syncEntryMetrics(entry: TrackedEntry): boolean {
  const { el } = entry;
  if (!el.isConnected || el.closest(ANIMATING_ANCESTOR_SELECTOR)) {
    resetAxisUnavailable(entry, 'y');
    resetAxisUnavailable(entry, 'x');
    return false;
  }

  syncObservedNodes(entry);

  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    resetAxisUnavailable(entry, 'y');
    resetAxisUnavailable(entry, 'x');
    return false;
  }

  const style = window.getComputedStyle(el);
  const isRtl = style.direction === 'rtl';
  entry.isRtl = isRtl;

  const activelyDragging = entry.y.dragging || entry.x.dragging;
  if (!activelyDragging && isOccluded(el, rect, isRtl)) {
    resetAxisUnavailable(entry, 'y');
    resetAxisUnavailable(entry, 'x');
    return false;
  }

  const canY = isElementScrollableAxis(el, 'y', style);
  const canX = isElementScrollableAxis(el, 'x', style);

  const yKey = `${el.scrollHeight}:${el.clientHeight}`;
  if (entry.y.clampedKey !== yKey || el.scrollTop > (entry.y.clampedMaxScroll ?? Infinity) + 0.05) {
    entry.y.clampedMaxScroll = undefined;
    entry.y.clampedKey = yKey;
  }

  const yGeo = canY
    ? computeAxisGeometry(
        el,
        rect,
        style,
        entry.isPage,
        isRtl,
        'y',
        canY,
        canX,
        el.clientHeight,
        el.scrollHeight,
        el.scrollTop,
        entry.y.clampedMaxScroll
      )
    : null;
  if (yGeo) {
    Object.assign(entry.y, yGeo);
    if (!entry.isPage) {
      entry.y.visible = true;
    }
  } else {
    resetAxisUnavailable(entry, 'y');
  }

  const xKey = `${el.scrollWidth}:${el.clientWidth}`;
  const xPosAbs = isRtl ? Math.abs(el.scrollLeft) : el.scrollLeft;
  if (entry.x.clampedKey !== xKey || xPosAbs > (entry.x.clampedMaxScroll ?? Infinity) + 0.05) {
    entry.x.clampedMaxScroll = undefined;
    entry.x.clampedKey = xKey;
  }

  const xGeo = canX
    ? computeAxisGeometry(
        el,
        rect,
        style,
        entry.isPage,
        isRtl,
        'x',
        canY,
        canX,
        el.clientWidth,
        el.scrollWidth,
        el.scrollLeft,
        entry.x.clampedMaxScroll
      )
    : null;
  if (xGeo) {
    Object.assign(entry.x, xGeo);
    if (!entry.isPage) {
      entry.x.visible = true;
    }
  } else {
    resetAxisUnavailable(entry, 'x');
  }

  return entry.y.available || entry.x.available;
}

function ensureEntry(el: HTMLElement): { entry: TrackedEntry; isNew: boolean } {
  const existing = elToEntry.get(el);
  if (existing) {
    existing.isPage = isPageScrollContainer(el);
    return { entry: existing, isNew: false };
  }

  const created: TrackedEntry = {
    id: nextEntryId++,
    el,
    isPage: isPageScrollContainer(el),
    isRtl: window.getComputedStyle(el).direction === 'rtl',
    y: createAxisMetrics(),
    x: createAxisMetrics(),
    observedNodes: new Set<Element>(),
  };
  const reactiveEntry = reactive(created) as TrackedEntry;
  elToEntry.set(el, reactiveEntry);
  entries.push(reactiveEntry);
  syncObservedNodes(reactiveEntry);
  return { entry: reactiveEntry, isNew: true };
}

function pruneEntryNow(entry: TrackedEntry): void {
  clearAxisTimer(entry.y);
  clearAxisTimer(entry.x);
  clearPruneTimer(entry);
  if (resizeObserver) {
    for (const node of entry.observedNodes) {
      resizeObserver.unobserve(node);
    }
  }
  entry.observedNodes.clear();
  elToEntry.delete(entry.el);
  const idx = entries.indexOf(entry);
  if (idx !== -1) {
    entries.splice(idx, 1);
  }
}

function schedulePrune(entry: TrackedEntry): void {
  clearPruneTimer(entry);
  if (
    entry.y.visible ||
    entry.x.visible ||
    entry.y.hovered ||
    entry.x.hovered ||
    entry.y.dragging ||
    entry.x.dragging
  ) {
    return;
  }
  if (typeof window === 'undefined') {
    pruneEntryNow(entry);
    return;
  }
  entry.pruneTimer = window.setTimeout(() => {
    entry.pruneTimer = undefined;
    if (
      !entry.y.visible &&
      !entry.x.visible &&
      !entry.y.hovered &&
      !entry.x.hovered &&
      !entry.y.dragging &&
      !entry.x.dragging
    ) {
      pruneEntryNow(entry);
    }
  }, PRUNE_DELAY_MS);
}

function scheduleAxisHide(entry: TrackedEntry, axis: ScrollAxis, delayMs: number): void {
  if (!entry.isPage) return;
  const metrics = entry[axis];
  clearAxisTimer(metrics);
  if (metrics.hovered || metrics.dragging || typeof window === 'undefined') {
    return;
  }
  metrics.hideTimer = window.setTimeout(() => {
    metrics.hideTimer = undefined;
    if (!metrics.hovered && !metrics.dragging) {
      metrics.visible = false;
      schedulePrune(entry);
    }
  }, delayMs);
}

function revealElementAxis(
  el: HTMLElement,
  axis?: ScrollAxis,
  hideAfterMs = SCROLL_HIDE_MS
): void {
  const { entry } = ensureEntry(el);
  clearPruneTimer(entry);
  const hasAny = syncEntryMetrics(entry);
  if (!hasAny) {
    pruneEntryNow(entry);
    return;
  }

  let shown = false;
  if ((!axis || axis === 'y') && entry.y.available) {
    entry.y.visible = true;
    scheduleAxisHide(entry, 'y', hideAfterMs);
    shown = true;
  }
  if ((!axis || axis === 'x') && entry.x.available) {
    entry.x.visible = true;
    scheduleAxisHide(entry, 'x', hideAfterMs);
    shown = true;
  }
  if (!shown) {
    schedulePrune(entry);
  }
}

function scanNonPageContainers(): void {
  if (typeof document === 'undefined' || isOverlayTransitionRunning()) return;
  const nodes = document.querySelectorAll<HTMLElement>(NON_PAGE_SCROLL_SELECTORS);
  for (const el of nodes) {
    if (el.closest(ANIMATING_ANCESTOR_SELECTOR)) continue;
    const { canY, canX } = getElementScrollableAxes(el);
    if (canY || canX) {
      const { entry } = ensureEntry(el);
      clearPruneTimer(entry);
      if (!syncEntryMetrics(entry)) {
        pruneEntryNow(entry);
      }
    }
  }
}

function refreshAllTrackedMetrics(): void {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (!syncEntryMetrics(entry)) {
      pruneEntryNow(entry);
    }
  }
}

function scanAndRefresh(): void {
  scanNonPageContainers();
  refreshAllTrackedMetrics();
}

function scheduleScanAndRefresh(): void {
  if (unmounted || refreshRafId !== undefined || typeof window === 'undefined') return;
  refreshRafId = window.requestAnimationFrame(() => {
    refreshRafId = undefined;
    if (unmounted) return;
    scanAndRefresh();
  });
}

function flashPageContainers(delayMs: number): void {
  if (typeof document === 'undefined' || isOverlayTransitionRunning()) return;
  const nodes = document.querySelectorAll<HTMLElement>(PAGE_SCROLL_SELECTORS);
  for (const el of nodes) {
    if (el.closest(ANIMATING_ANCESTOR_SELECTOR)) continue;
    const { canY, canX } = getElementScrollableAxes(el);
    if (canY || canX) {
      revealElementAxis(el, undefined, delayMs);
    }
  }
}

async function syncAllOnRouteOrMount(): Promise<void> {
  await nextTick();
  if (unmounted || typeof window === 'undefined') return;
  if (routeSyncRafId !== undefined) {
    window.cancelAnimationFrame(routeSyncRafId);
  }
  routeSyncRafId = window.requestAnimationFrame(() => {
    routeSyncRafId = undefined;
    if (unmounted) return;
    scanAndRefresh();
    flashPageContainers(PAGE_FLASH_MS);
  });
}

function flushScrollUpdates(): void {
  scrollRafId = undefined;
  if (unmounted) {
    pendingScrollTargets.clear();
    return;
  }
  const targets = [...pendingScrollTargets];
  pendingScrollTargets.clear();

  const updated = new Set<HTMLElement>();
  for (const target of targets) {
    const { canY, canX } = getElementScrollableAxes(target);
    if (canY || canX) {
      revealElementAxis(target, undefined, SCROLL_HIDE_MS);
      updated.add(target);
    }
  }
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (updated.has(entry.el)) continue;
    if (!syncEntryMetrics(entry)) {
      pruneEntryNow(entry);
    }
  }
}

function onWindowScroll(e: Event): void {
  if (unmounted || typeof window === 'undefined') return;
  const target = e.target;
  if (target instanceof HTMLElement) {
    pendingScrollTargets.add(target);
  }
  if (scrollRafId === undefined) {
    scrollRafId = window.requestAnimationFrame(flushScrollUpdates);
  }
}

function onDocumentWheel(e: WheelEvent): void {
  const preferredAxis: ScrollAxis = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? 'x' : 'y';
  const target =
    findScrollableAncestor(e.target, preferredAxis) ?? findScrollableAncestor(e.target);
  if (target) {
    revealElementAxis(target, preferredAxis, SCROLL_HIDE_MS);
  }
}

function processPointerHover(): void {
  moveRafId = undefined;
  if (unmounted || dragState) return;
  const targetEl = lastPointerTarget instanceof Element ? lastPointerTarget : null;
  if (targetEl?.closest('.custom-scrollbar-layer')) return;

  let node: HTMLElement | null =
    lastPointerTarget instanceof HTMLElement
      ? lastPointerTarget
      : targetEl?.parentElement ?? null;

  while (node && node !== document.body && node !== document.documentElement) {
    const { canY, canX } = getElementScrollableAxes(node);
    if (canY || canX) {
      if (isPageScrollContainer(node)) {
        const rect = node.getBoundingClientRect();
        const isRtl = window.getComputedStyle(node).direction === 'rtl';
        const nearYEdge = isRtl
          ? lastPointerX - rect.left <= PROXIMITY_PX && lastPointerX >= rect.left - 4
          : rect.right - lastPointerX <= PROXIMITY_PX && lastPointerX <= rect.right + 4;
        if (canY && nearYEdge) {
          revealElementAxis(node, 'y', HOVER_HIDE_MS);
        }
        if (
          canX &&
          rect.bottom - lastPointerY <= PROXIMITY_PX &&
          lastPointerY <= rect.bottom + 4
        ) {
          revealElementAxis(node, 'x', HOVER_HIDE_MS);
        }
      } else {
        revealElementAxis(node, undefined, SCROLL_HIDE_MS);
      }
    }
    node = node.parentElement;
  }
}

function onDocumentPointerMove(e: PointerEvent): void {
  if (unmounted || dragState) return;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
  lastPointerTarget = e.target;
  if (moveRafId === undefined && typeof window !== 'undefined') {
    moveRafId = window.requestAnimationFrame(processPointerHover);
  }
}

function onDocumentClick(e: MouseEvent): void {
  if (unmounted || typeof window === 'undefined' || isOverlayTransitionRunning()) return;
  const target = e.target;
  if (
    target instanceof Element &&
    (target.closest('.custom-scrollbar-layer') || target.closest(ANIMATING_ANCESTOR_SELECTOR))
  ) {
    return;
  }
  if (clickRafId !== undefined) {
    window.cancelAnimationFrame(clickRafId);
  }
  clickRafId = window.requestAnimationFrame(() => {
    clickRafId = undefined;
    if (unmounted || isOverlayTransitionRunning()) return;
    scanAndRefresh();
    const ancestor = findScrollableAncestor(target);
    if (ancestor && !ancestor.closest(ANIMATING_ANCESTOR_SELECTOR)) {
      revealElementAxis(ancestor, undefined, CLICK_FLASH_MS);
    }
  });
}

const LAYOUT_TRANSITION_PROPS = new Set([
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'top',
  'right',
  'bottom',
  'left',
  'inset',
  'padding',
  'margin',
  'transform',
  'flex',
  'flex-basis',
]);

function onTransitionEnd(e: TransitionEvent): void {
  if (e.propertyName && !LAYOUT_TRANSITION_PROPS.has(e.propertyName)) {
    return;
  }
  const target = e.target;
  if (target instanceof Element && target.closest('.custom-scrollbar-layer')) {
    return;
  }
  scheduleScanAndRefresh();
}

function onTrackPointerEnter(entry: TrackedEntry, axis: ScrollAxis): void {
  const metrics = entry[axis];
  metrics.hovered = true;
  metrics.visible = true;
  clearPruneTimer(entry);
  clearAxisTimer(metrics);
}

function onTrackPointerLeave(entry: TrackedEntry, axis: ScrollAxis): void {
  const metrics = entry[axis];
  metrics.hovered = false;
  if (!metrics.dragging && entry.isPage) {
    scheduleAxisHide(entry, axis, HOVER_HIDE_MS);
  }
}

function removeDragWindowListeners(): void {
  if (typeof window === 'undefined') return;
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', onDragEnd);
  window.removeEventListener('pointercancel', onDragEnd);
  window.removeEventListener('blur', onDragEnd);
}

function applyAxisScroll(entry: TrackedEntry, axis: ScrollAxis, nextPos: number): void {
  const metrics = entry[axis];
  const scrollSize = axis === 'y' ? entry.el.scrollHeight : entry.el.scrollWidth;
  const clientSize = axis === 'y' ? entry.el.clientHeight : entry.el.clientWidth;
  if (axis === 'y') {
    entry.el.scrollTop = nextPos;
  } else {
    entry.el.scrollLeft = entry.isRtl ? -nextPos : nextPos;
  }
  const actualPos =
    axis === 'y'
      ? entry.el.scrollTop
      : entry.isRtl
        ? Math.abs(entry.el.scrollLeft)
        : entry.el.scrollLeft;
  if (nextPos >= metrics.maxScroll - 0.5 && actualPos > 0 && actualPos < nextPos - 0.05) {
    metrics.clampedMaxScroll = actualPos;
    metrics.clampedKey = `${scrollSize}:${clientSize}`;
  }
  syncEntryMetrics(entry);
}

function onDragMove(e: PointerEvent): void {
  if (!dragState) return;
  const { entry, axis, startClient, startScroll, maxScroll, maxThumbTravel } = dragState;
  const rawDelta = (axis === 'y' ? e.clientY : e.clientX) - startClient;
  const deltaPx = axis === 'x' && entry.isRtl ? -rawDelta : rawDelta;
  const scrollDelta = maxThumbTravel > 0 ? (deltaPx / maxThumbTravel) * maxScroll : 0;
  const nextPos = Math.min(maxScroll, Math.max(0, startScroll + scrollDelta));
  applyAxisScroll(entry, axis, nextPos);
}

function onDragEnd(): void {
  if (!dragState) return;
  const { entry, axis, trackEl, pointerId } = dragState;
  dragState = null;
  try {
    if (trackEl.hasPointerCapture?.(pointerId)) {
      trackEl.releasePointerCapture(pointerId);
    }
  } catch {
    // ignore pointer capture release errors
  }
  removeDragWindowListeners();
  if (typeof document !== 'undefined') {
    document.body.style.userSelect = prevBodyUserSelect;
  }
  const metrics = entry[axis];
  metrics.dragging = false;
  if (!metrics.available) {
    schedulePrune(entry);
    return;
  }
  if (entry.isPage && !metrics.hovered) {
    scheduleAxisHide(entry, axis, HOVER_HIDE_MS);
  }
}

function onTrackPointerDown(entry: TrackedEntry, axis: ScrollAxis, e: PointerEvent): void {
  if (e.button !== undefined && e.button !== 0) return;
  const trackEl = e.currentTarget as HTMLElement | null;
  const targetEl = e.target as Element | null;
  syncEntryMetrics(entry);
  const metrics = entry[axis];
  if (!trackEl || !metrics.available) return;

  try {
    trackEl.setPointerCapture?.(e.pointerId);
  } catch {
    // ignore pointer capture failures on synthetic events
  }

  if (!targetEl?.closest('.csb-thumb')) {
    const trackRect = trackEl.getBoundingClientRect();
    const clickRel = axis === 'y' ? e.clientY - trackRect.top : e.clientX - trackRect.left;
    const maxThumbTravel = Math.max(0, metrics.trackLength - metrics.thumbLength);
    const targetOffset = Math.min(maxThumbTravel, Math.max(0, clickRel - metrics.thumbLength / 2));
    const targetScroll =
      maxThumbTravel > 0
        ? axis === 'x' && entry.isRtl
          ? (1 - targetOffset / maxThumbTravel) * metrics.maxScroll
          : (targetOffset / maxThumbTravel) * metrics.maxScroll
        : 0;
    applyAxisScroll(entry, axis, targetScroll);
    if (!metrics.available) {
      try {
        if (trackEl.hasPointerCapture?.(e.pointerId)) {
          trackEl.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      return;
    }
  }

  prevBodyUserSelect = typeof document !== 'undefined' ? document.body.style.userSelect : '';
  if (typeof document !== 'undefined') {
    document.body.style.userSelect = 'none';
  }

  metrics.dragging = true;
  metrics.visible = true;
  clearPruneTimer(entry);
  clearAxisTimer(metrics);

  dragState = {
    entry,
    axis,
    trackEl,
    pointerId: e.pointerId,
    startClient: axis === 'y' ? e.clientY : e.clientX,
    startScroll:
      axis === 'y'
        ? entry.el.scrollTop
        : entry.isRtl
          ? Math.abs(entry.el.scrollLeft)
          : entry.el.scrollLeft,
    maxScroll: metrics.maxScroll,
    maxThumbTravel: metrics.maxThumbTravel,
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragEnd);
    window.addEventListener('pointercancel', onDragEnd);
    window.addEventListener('blur', onDragEnd);
  }
}

watch(
  () => route.fullPath,
  () => {
    void syncAllOnRouteOrMount();
  }
);

onMounted(() => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      scheduleScanAndRefresh();
    });
  }
  if (typeof MutationObserver !== 'undefined') {
    bodyMutationObserver = new MutationObserver((mutations) => {
      const hasExternalMutation = mutations.some((m) => {
        const target = m.target;
        if (
          target instanceof Element &&
          (target.closest('.custom-scrollbar-layer') ||
            target.closest('.theme-transition-overlay') ||
            target.closest('.modal-scrim'))
        ) {
          return false;
        }
        if (m.type === 'childList' && target === document.body) {
          const changed = [...m.addedNodes, ...m.removedNodes];
          return changed.some(
            (n) =>
              !(
                n instanceof Element &&
                (n.classList.contains('custom-scrollbar-layer') ||
                  n.classList.contains('theme-transition-overlay') ||
                  n.classList.contains('modal-scrim'))
              )
          );
        }
        return true;
      });
      if (hasExternalMutation) {
        scheduleScanAndRefresh();
      }
    });
    bodyMutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'open', 'aria-hidden'],
    });
    dirMutationObserver = new MutationObserver(() => {
      scheduleScanAndRefresh();
    });
    dirMutationObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['dir'],
    });
  }
  window.addEventListener('scroll', onWindowScroll, { capture: true, passive: true });
  document.addEventListener('wheel', onDocumentWheel, { capture: true, passive: true });
  document.addEventListener('pointermove', onDocumentPointerMove, { passive: true });
  document.addEventListener('click', onDocumentClick, { capture: true, passive: true });
  document.addEventListener('transitionend', onTransitionEnd, { capture: true, passive: true });
  window.addEventListener('resize', scheduleScanAndRefresh, { passive: true });
  void syncAllOnRouteOrMount();
});

onBeforeUnmount(() => {
  unmounted = true;
  if (dragState) {
    onDragEnd();
  }
  if (typeof window !== 'undefined') {
    if (moveRafId !== undefined) {
      window.cancelAnimationFrame(moveRafId);
      moveRafId = undefined;
    }
    if (refreshRafId !== undefined) {
      window.cancelAnimationFrame(refreshRafId);
      refreshRafId = undefined;
    }
    if (routeSyncRafId !== undefined) {
      window.cancelAnimationFrame(routeSyncRafId);
      routeSyncRafId = undefined;
    }
    if (clickRafId !== undefined) {
      window.cancelAnimationFrame(clickRafId);
      clickRafId = undefined;
    }
    if (scrollRafId !== undefined) {
      window.cancelAnimationFrame(scrollRafId);
      scrollRafId = undefined;
    }
    window.removeEventListener('scroll', onWindowScroll, true);
    window.removeEventListener('resize', scheduleScanAndRefresh);
  }
  pendingScrollTargets.clear();
  if (typeof document !== 'undefined') {
    document.removeEventListener('wheel', onDocumentWheel, true);
    document.removeEventListener('pointermove', onDocumentPointerMove);
    document.removeEventListener('click', onDocumentClick, true);
    document.removeEventListener('transitionend', onTransitionEnd, true);
  }
  dirMutationObserver?.disconnect();
  dirMutationObserver = null;
  bodyMutationObserver?.disconnect();
  bodyMutationObserver = null;
  resizeObserver?.disconnect();
  resizeObserver = null;
  for (const entry of [...entries]) {
    pruneEntryNow(entry);
  }
  elToEntry.clear();
  entries.splice(0, entries.length);
});
</script>

<template>
  <Teleport to="body">
    <div class="custom-scrollbar-layer" aria-hidden="true">
      <template v-for="entry in entries" :key="entry.id">
        <div
          v-if="entry.y.available"
          class="csb-track csb-track-y"
          :class="{
            'is-page': entry.isPage,
            'is-non-page': !entry.isPage,
            'is-rtl': entry.isRtl,
            'is-visible': entry.y.visible,
            'is-hovered': entry.y.hovered,
            'is-dragging': entry.y.dragging,
          }"
          :style="{
            top: `${entry.y.trackTop}px`,
            left: `${entry.y.trackLeft}px`,
            height: `${entry.y.trackLength}px`,
          }"
          @pointerenter="onTrackPointerEnter(entry, 'y')"
          @pointerleave="onTrackPointerLeave(entry, 'y')"
          @pointerdown.stop.prevent="onTrackPointerDown(entry, 'y', $event)"
          @mousedown.stop.prevent
          @click.stop
        >
          <div
            class="csb-thumb csb-thumb-y"
            :style="{
              height: `${entry.y.thumbLength}px`,
              transform: `translate3d(0, ${entry.y.thumbOffset}px, 0)`,
            }"
          />
        </div>

        <div
          v-if="entry.x.available"
          class="csb-track csb-track-x"
          :class="{
            'is-page': entry.isPage,
            'is-non-page': !entry.isPage,
            'is-visible': entry.x.visible,
            'is-hovered': entry.x.hovered,
            'is-dragging': entry.x.dragging,
          }"
          :style="{
            top: `${entry.x.trackTop}px`,
            left: `${entry.x.trackLeft}px`,
            width: `${entry.x.trackLength}px`,
          }"
          @pointerenter="onTrackPointerEnter(entry, 'x')"
          @pointerleave="onTrackPointerLeave(entry, 'x')"
          @pointerdown.stop.prevent="onTrackPointerDown(entry, 'x', $event)"
          @mousedown.stop.prevent
          @click.stop
        >
          <div
            class="csb-thumb csb-thumb-x"
            :style="{
              width: `${entry.x.thumbLength}px`,
              transform: `translate3d(${entry.x.thumbOffset}px, 0, 0)`,
            }"
          />
        </div>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.custom-scrollbar-layer {
  position: fixed;
  inset: 0;
  z-index: 125;
  pointer-events: none;
  overflow: hidden;
}

.csb-track {
  position: fixed;
  border-radius: 999px;
  pointer-events: none;
  touch-action: none;
  opacity: 0;
  background: transparent;
  transition: opacity 280ms cubic-bezier(0.22, 1, 0.36, 1);
}

.csb-track.is-visible,
.csb-track.is-dragging {
  pointer-events: auto;
  opacity: 1;
  transition: opacity 140ms cubic-bezier(0.22, 1, 0.36, 1);
}

.csb-track-y.is-page {
  width: 14px;
}

.csb-track-y.is-non-page {
  width: 11px;
}

.csb-track-x.is-page {
  height: 14px;
}

.csb-track-x.is-non-page {
  height: 11px;
}

.csb-thumb {
  position: absolute;
  border-radius: 999px;
  background: var(--csb-thumb);
  will-change: transform;
  transition:
    width 150ms cubic-bezier(0.22, 1, 0.36, 1),
    height 150ms cubic-bezier(0.22, 1, 0.36, 1),
    left 150ms cubic-bezier(0.22, 1, 0.36, 1),
    right 150ms cubic-bezier(0.22, 1, 0.36, 1),
    bottom 150ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 150ms ease;
}

.csb-track-y.is-page .csb-thumb-y {
  top: 0;
  right: 3px;
  width: 7px;
}

.csb-track-y.is-page.is-rtl .csb-thumb-y {
  right: auto;
  left: 3px;
}

.csb-track-y.is-page.is-hovered .csb-thumb-y,
.csb-track-y.is-page.is-dragging .csb-thumb-y {
  right: 2px;
  width: 9px;
}

.csb-track-y.is-page.is-rtl.is-hovered .csb-thumb-y,
.csb-track-y.is-page.is-rtl.is-dragging .csb-thumb-y {
  right: auto;
  left: 2px;
}

.csb-track-y.is-non-page .csb-thumb-y {
  top: 0;
  right: 2px;
  width: 7px;
}

.csb-track-y.is-non-page.is-rtl .csb-thumb-y {
  right: auto;
  left: 2px;
}

.csb-track-y.is-non-page.is-hovered .csb-thumb-y,
.csb-track-y.is-non-page.is-dragging .csb-thumb-y {
  right: 1.5px;
  width: 8px;
}

.csb-track-y.is-non-page.is-rtl.is-hovered .csb-thumb-y,
.csb-track-y.is-non-page.is-rtl.is-dragging .csb-thumb-y {
  right: auto;
  left: 1.5px;
}

.csb-track-x.is-page .csb-thumb-x {
  left: 0;
  bottom: 3px;
  height: 7px;
}

.csb-track-x.is-page.is-hovered .csb-thumb-x,
.csb-track-x.is-page.is-dragging .csb-thumb-x {
  bottom: 2px;
  height: 9px;
}

.csb-track-x.is-non-page .csb-thumb-x {
  left: 0;
  bottom: 2px;
  height: 7px;
}

.csb-track-x.is-non-page.is-hovered .csb-thumb-x,
.csb-track-x.is-non-page.is-dragging .csb-thumb-x {
  bottom: 1.5px;
  height: 8px;
}

.csb-track.is-hovered .csb-thumb {
  background: var(--csb-thumb-hover);
}

.csb-track.is-dragging .csb-thumb {
  background: var(--csb-thumb-active);
}
</style>
