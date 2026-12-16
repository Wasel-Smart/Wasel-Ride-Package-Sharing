/**
 * Tests for advancedToast pure DOM helpers.
 * Runs in jsdom (vitest environment = jsdom).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

// wasel-ds exports pure style constants — no DOM, no imports needed
vi.mock('../wasel-ds', () => ({
  C: { green: '#72C70D', gold: '#FFBE5C', cyan: '#00BCD4' },
  SH: { lg: '0 4px 16px rgba(0,0,0,0.3)' },
  R: { lg: '12px', md: '8px', full: '9999px' },
  F: 'Inter, sans-serif',
}));

import {
  showToast,
  showSuccessToast,
  showErrorToast,
  showWarningToast,
  showInfoToast,
  dismissToast,
  dismissAllToasts,
} from '../advancedToast';

beforeEach(() => {
  dismissAllToasts();
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  vi.useFakeTimers();
});

describe('showToast', () => {
  it('returns a unique toast ID', () => {
    const id1 = showToast({ message: 'Hello' });
    const id2 = showToast({ message: 'World' });
    expect(id1).toBeTruthy();
    expect(id2).toBeTruthy();
    expect(id1).not.toBe(id2);
  });

  it('appends a container element to the body', () => {
    showToast({ message: 'Test' });
    const container = document.getElementById('wasel-toast-container-bottom');
    expect(container).not.toBeNull();
  });

  it('renders the message text in the DOM', () => {
    showToast({ message: 'My toast message' });
    expect(document.body.textContent).toContain('My toast message');
  });

  it('places toast at top position when specified', () => {
    showToast({ message: 'Top toast', position: 'top' });
    const container = document.getElementById('wasel-toast-container-top');
    expect(container).not.toBeNull();
  });
});

describe('showSuccessToast / showErrorToast / showWarningToast / showInfoToast', () => {
  it('showSuccessToast renders the message', () => {
    showSuccessToast('Success!');
    expect(document.body.textContent).toContain('Success!');
  });

  it('showErrorToast renders the message', () => {
    showErrorToast('Something went wrong');
    expect(document.body.textContent).toContain('Something went wrong');
  });

  it('showWarningToast renders the message', () => {
    showWarningToast('Low balance');
    expect(document.body.textContent).toContain('Low balance');
  });

  it('showInfoToast renders the message', () => {
    showInfoToast('Trip updated');
    expect(document.body.textContent).toContain('Trip updated');
  });
});

describe('dismissToast', () => {
  it('dismisses a specific toast after the animation delay', () => {
    const id = showToast({ message: 'Goodbye' });
    expect(document.body.textContent).toContain('Goodbye');
    dismissToast(id);
    // The element starts its slide-out animation; after 300ms it is removed
    vi.advanceTimersByTime(350);
    expect(document.body.textContent).not.toContain('Goodbye');
  });

  it('is a no-op for an unknown toast ID', () => {
    expect(() => dismissToast('nonexistent-id')).not.toThrow();
  });
});

describe('dismissAllToasts', () => {
  it('removes all active toasts', () => {
    showSuccessToast('Toast 1');
    showErrorToast('Toast 2');
    expect(document.body.textContent).toContain('Toast 1');
    dismissAllToasts();
    vi.advanceTimersByTime(350);
    expect(document.body.textContent).not.toContain('Toast 1');
    expect(document.body.textContent).not.toContain('Toast 2');
  });
});

describe('auto-dismiss', () => {
  it('removes the toast after the duration expires', () => {
    showToast({ message: 'Auto-gone', duration: 2000 });
    expect(document.body.textContent).toContain('Auto-gone');
    vi.advanceTimersByTime(2350); // duration + animation
    expect(document.body.textContent).not.toContain('Auto-gone');
  });

  it('stays when duration is 0 (no auto-dismiss)', () => {
    showToast({ message: 'Sticky', duration: 0 });
    vi.advanceTimersByTime(60000);
    expect(document.body.textContent).toContain('Sticky');
  });
});
