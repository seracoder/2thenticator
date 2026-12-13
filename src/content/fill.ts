// The autofill bridge, injected on demand into web pages via
// chrome.scripting.executeScript({files:['content.js']}).
// Exposes window.__twothFill(code): picks the most likely OTP input and fills it,
// firing the events React/Vue/vanilla forms listen for. No imports - single IIFE.
(function () {
  'use strict';
  if ((window as unknown as { __twothFill?: unknown }).__twothFill) return;

  // "password" alone must NOT match: only OTP-ish words do.
  const KEYWORDS = /otp|one[-_ ]?time|2fa|mfa|two[-_ ]?factor|auth(?:enticat|oriz)?|token|verif|code|passcode|pin\b/i;
  /** Minimum score for an input to be considered an OTP field at all. */
  const MIN_SCORE = 10;

  function describe(el: HTMLInputElement): string {
    return [el.id, el.name, el.placeholder, el.getAttribute('aria-label'), el.className, el.getAttribute('data-testid')].join(' ');
  }

  function isVisible(el: HTMLInputElement): boolean {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && el.offsetParent !== null;
  }

  function score(el: HTMLInputElement): number {
    let s = 0;
    // An explicitly focused field is the user's stated target - it outranks heuristics.
    if (el === document.activeElement) s += 150;
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (ac === 'one-time-code') s += 100;
    if (ac === 'current-password' || ac === 'new-password' || ac === 'username' || ac === 'email') s -= 60;
    if (KEYWORDS.test(describe(el))) s += 40;
    if (el.inputMode === 'numeric' || el.type === 'tel' || el.type === 'number') s += 10;
    if (el.maxLength === 1) s += 10; // one-digit-per-box OTP layouts
    else if (el.maxLength > 0 && el.maxLength <= 8) s += 5;
    if (!isVisible(el)) s -= 200;
    if (el.type === 'hidden' || el.disabled || el.readOnly) s -= 200;
    return s;
  }

  function pickTarget(): HTMLInputElement | null {
    const inputs = Array.from(document.querySelectorAll('input')) as HTMLInputElement[];
    const candidates = inputs.filter((el) => {
      const type = el.type.toLowerCase();
      if (el.disabled || el.readOnly) return false;
      if (type === 'password') {
        // A password field is only a target when it is explicitly an OTP box.
        const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
        return ac === 'one-time-code' || KEYWORDS.test(describe(el));
      }
      return ['text', 'tel', 'number', 'search', ''].includes(type) || el.autocomplete === 'one-time-code';
    });
    let best: HTMLInputElement | null = null;
    let bestScore = -Infinity;
    for (const el of candidates) {
      const s = score(el);
      if (s > bestScore) {
        best = el;
        bestScore = s;
      }
    }
    // Never guess: a plain visible text box (username, search...) is not an OTP field.
    return best && bestScore >= MIN_SCORE ? best : null;
  }

  function setValue(el: HTMLInputElement, value: string): void {
    // React 16+ tracks the value setter; use the prototype setter so it notices.
    const proto = Object.getPrototypeOf(el);
    const descriptor =
      Object.getOwnPropertyDescriptor(proto, 'value') ?? Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    descriptor?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** Six single-character boxes (a very common OTP layout): the run of maxlength=1 inputs that contains `target`. */
  function digitBoxes(target: HTMLInputElement, length: number): HTMLInputElement[] | null {
    if (target.maxLength !== 1) return null;
    const scope = target.form ?? target.parentElement?.parentElement?.parentElement ?? document;
    const boxes = (Array.from(scope.querySelectorAll('input')) as HTMLInputElement[]).filter(
      (el) => el.maxLength === 1 && !el.disabled && !el.readOnly && isVisible(el) && el.type !== 'password' && el.type !== 'hidden',
    );
    const start = boxes.indexOf(target);
    if (start < 0 || boxes.length < length) return null;
    // Fill from the target box onward, shifting back if the run would overflow the group.
    const from = Math.min(start, boxes.length - length);
    return boxes.slice(from, from + length);
  }

  function applyValue(el: HTMLInputElement, value: string): void {
    el.focus();
    const boxes = digitBoxes(el, value.length);
    if (boxes) {
      boxes.forEach((box, i) => setValue(box, value[i]!));
      boxes[boxes.length - 1]!.focus();
      return;
    }
    setValue(el, value);
  }

  (window as unknown as { __twothFill: (code: string) => { ok: boolean; reason?: string } }).__twothFill =
    function (code: string): { ok: boolean; reason?: string } {
      const target = pickTarget();
      if (!target) return { ok: false, reason: 'no-input' };
      applyValue(target, code);
      return { ok: true };
    };
})();
