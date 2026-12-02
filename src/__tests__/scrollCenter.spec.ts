import { describe, expect, it } from 'vitest';
import { centerChildInScrollContainer } from '@/utils/scrollCenter';

function makeMockScrollEnv(opts: {
  clientHeight: number;
  scrollHeight: number;
  targetOffsetTop: number;
  targetHeight: number;
  sameOffsetParent?: boolean;
}) {
  const container = document.createElement('div');
  const target = document.createElement('button');
  container.appendChild(target);

  Object.defineProperty(container, 'clientHeight', { value: opts.clientHeight, configurable: true });
  Object.defineProperty(container, 'scrollHeight', { value: opts.scrollHeight, configurable: true });
  Object.defineProperty(target, 'offsetHeight', { value: opts.targetHeight, configurable: true });
  Object.defineProperty(target, 'offsetTop', { value: opts.targetOffsetTop, configurable: true });
  Object.defineProperty(target, 'offsetParent', {
    value: opts.sameOffsetParent === false ? document.body : container,
    configurable: true,
  });

  container.scrollTop = 0;
  return { container, target };
}

describe('centerChildInScrollContainer', () => {
  it('centers a middle item inside the scroll viewport', () => {
    // 20 items x 36px = 720px; viewport = 264px; maxScroll = 456px
    // 14th item (index 13) offsetTop = 468px -> targetTop = 468 - (264 - 36)/2 = 354px
    const { container, target } = makeMockScrollEnv({
      clientHeight: 264,
      scrollHeight: 720,
      targetOffsetTop: 468,
      targetHeight: 36,
    });
    centerChildInScrollContainer(container, target);
    expect(container.scrollTop).toBe(354);
  });

  it('clamps to 0 when the target is near the top', () => {
    const { container, target } = makeMockScrollEnv({
      clientHeight: 264,
      scrollHeight: 720,
      targetOffsetTop: 40,
      targetHeight: 36,
    });
    centerChildInScrollContainer(container, target);
    expect(container.scrollTop).toBe(0);
  });

  it('clamps to maxScroll when the target is near the bottom', () => {
    const { container, target } = makeMockScrollEnv({
      clientHeight: 264,
      scrollHeight: 720,
      targetOffsetTop: 680,
      targetHeight: 36,
    });
    centerChildInScrollContainer(container, target);
    expect(container.scrollTop).toBe(456);
  });

  it('resets scrollTop to 0 when content fits without scrolling', () => {
    const { container, target } = makeMockScrollEnv({
      clientHeight: 264,
      scrollHeight: 200,
      targetOffsetTop: 100,
      targetHeight: 36,
    });
    container.scrollTop = 24;
    centerChildInScrollContainer(container, target);
    expect(container.scrollTop).toBe(0);
  });
});
