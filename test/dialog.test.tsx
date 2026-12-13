// @vitest-environment jsdom
// Regression: the popup re-renders twice a second, and the dialog used to re-run its focus logic
// on every render - stealing focus from whatever field you were typing in and scrolling to the top.
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Dialog } from '../src/components/Dialog';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  // jsdom has no layout: treat everything as visible.
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get: () => document.body });
});

let root: Root | null = null;
let rerender: () => void = () => {};
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

function mount(open = true) {
  // Like the popup: a "New" button has focus when the dialog opens.
  const opener = document.createElement('button');
  opener.id = 'opener';
  document.body.appendChild(opener);
  opener.focus();
  const host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  function Harness() {
    const [, setTick] = useState(0);
    rerender = () => setTick((t) => t + 1); // simulates the 500 ms clock re-rendering the parent
    // NEW onClose identity on every render, exactly like `onClose={() => setOpen(false)}` inline.
    return (
      <Dialog open={open} onClose={() => {}} title="Test">
        <button id="tab">tab</button>
        <input id="first" placeholder="first" />
        <input id="second" placeholder="second" />
      </Dialog>
    );
  }
  act(() => root!.render(<Harness />));
}

describe('Dialog focus handling', () => {
  it('focuses the first text field on open (not the first button)', () => {
    mount();
    expect(document.activeElement?.id).toBe('first');
  });

  it('does NOT steal focus or reset anything when the parent re-renders', () => {
    mount();
    const second = document.querySelector<HTMLInputElement>('#second')!;
    act(() => second.focus());
    for (let i = 0; i < 6; i++) act(() => rerender());
    expect(document.activeElement?.id).toBe('second');
  });

  it('does not reset the dialog scroll position on re-render', () => {
    mount();
    const dialog = document.querySelector<HTMLElement>('[role=dialog]')!;
    dialog.scrollTop = 120;
    for (let i = 0; i < 4; i++) act(() => rerender());
    expect(dialog.scrollTop).toBe(120);
  });

  it('restores focus to the opener when the dialog actually closes', () => {
    mount();
    expect(document.activeElement?.id).toBe('first');
    act(() => root!.unmount());
    root = null;
    expect(document.activeElement?.id).toBe('opener');
  });

  it('keeps Tab inside the dialog', () => {
    mount();
    const last = document.querySelector<HTMLInputElement>('#second')!;
    act(() => last.focus());
    act(() => {
      last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    expect(document.activeElement?.id).toBe('tab'); // wrapped to the first focusable
  });
});
