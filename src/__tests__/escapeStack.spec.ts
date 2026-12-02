import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  handleHardwareBack,
  registerBackHandler,
  registerEscapeHandler,
} from '@/utils/escapeStack';

function dispatchEscape(): KeyboardEvent {
  const evt = new KeyboardEvent('keydown', {
    key: 'Escape',
    cancelable: true,
    bubbles: true,
  });
  document.dispatchEvent(evt);
  return evt;
}

describe('escapeStack', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('invokes only the highest-priority handler and stops propagation', () => {
    const called: string[] = [];
    const bubbleListener = vi.fn(() => {
      called.push('document-bubble');
    });
    document.addEventListener('keydown', bubbleListener);

    cleanups.push(
      registerEscapeHandler(90, () => {
        called.push('dropdown');
      })
    );
    cleanups.push(
      registerEscapeHandler(95, () => {
        called.push('drawer');
      })
    );
    cleanups.push(
      registerEscapeHandler(105, () => {
        called.push('confirm');
      })
    );

    const firstEvt = dispatchEscape();
    expect(firstEvt.defaultPrevented).toBe(true);
    expect(called).toEqual(['confirm']);
    expect(bubbleListener).not.toHaveBeenCalled();

    // Remove ConfirmDialog handler; next Escape should close SlideDrawer only
    cleanups.pop()?.();
    dispatchEscape();
    expect(called).toEqual(['confirm', 'drawer']);

    // Remove SlideDrawer handler; next Escape should close DropdownMenu only
    cleanups.pop()?.();
    dispatchEscape();
    expect(called).toEqual(['confirm', 'drawer', 'dropdown']);

    // Remove DropdownMenu handler; Escape should now fall through to document bubble listener
    cleanups.pop()?.();
    dispatchEscape();
    expect(bubbleListener).toHaveBeenCalledTimes(1);

    document.removeEventListener('keydown', bubbleListener);
  });

  it('orders equal-priority handlers LIFO', () => {
    const called: string[] = [];
    const unregFirst = registerEscapeHandler(95, () => {
      called.push('first');
    });
    const unregSecond = registerEscapeHandler(95, () => {
      called.push('second');
    });
    cleanups.push(unregFirst, unregSecond);

    dispatchEscape();
    expect(called).toEqual(['second']);

    unregSecond();
    dispatchEscape();
    expect(called).toEqual(['second', 'first']);
  });

  it('handles hardware back without triggering Escape-only filtering backwards', () => {
    const called: string[] = [];
    const unregWizard = registerBackHandler(20, () => {
      called.push('wizard-step');
    });
    const unregDrawer = registerEscapeHandler(95, () => {
      called.push('drawer');
    });
    cleanups.push(unregWizard, unregDrawer);

    // Hardware back closes highest-priority drawer first, leaving wizard step active
    expect(handleHardwareBack()).toBe(true);
    expect(called).toEqual(['drawer']);

    // Escape key ignores back-only wizard handler
    unregDrawer();
    const escEvt = dispatchEscape();
    expect(escEvt.defaultPrevented).toBe(false);
    expect(called).toEqual(['drawer']);

    // Next hardware back steps back in wizard
    expect(handleHardwareBack()).toBe(true);
    expect(called).toEqual(['drawer', 'wizard-step']);

    unregWizard();
    expect(handleHardwareBack()).toBe(false);
  });
});
