// @vitest-environment jsdom
// The autofill content script, run against small DOM fixtures. jsdom has no layout, so
// visibility (offsetParent / getBoundingClientRect) is stubbed: everything is visible unless
// `hidden` or display:none.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Fill = (code: string) => { ok: boolean; reason?: string };

function visible(el: HTMLElement): boolean {
  return !el.hidden && el.style.display !== 'none' && el.getAttribute('type') !== 'hidden';
}

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
    configurable: true,
    get() {
      return visible(this as HTMLElement) ? document.body : null;
    },
  });
  HTMLElement.prototype.getBoundingClientRect = function () {
    const v = visible(this as HTMLElement);
    return { width: v ? 120 : 0, height: v ? 24 : 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) };
  };
});

async function load(html: string): Promise<Fill> {
  document.body.innerHTML = html;
  delete (window as unknown as { __twothFill?: unknown }).__twothFill;
  vi.resetModules();
  await import('../src/content/fill');
  return (window as unknown as { __twothFill: Fill }).__twothFill;
}
const val = (sel: string) => (document.querySelector(sel) as HTMLInputElement).value;

describe('autofill content script', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('fills the one-time-code field, not the username', async () => {
    const fill = await load('<input id="u" name="username"><input id="o" autocomplete="one-time-code">');
    expect(fill('123456')).toEqual({ ok: true });
    expect(val('#o')).toBe('123456');
    expect(val('#u')).toBe('');
  });

  it('a focused field is the explicit target', async () => {
    const fill = await load('<input id="u" name="username"><input id="o" autocomplete="one-time-code">');
    (document.querySelector('#u') as HTMLInputElement).focus();
    expect(fill('111222')).toEqual({ ok: true });
    expect(val('#u')).toBe('111222');
  });

  it('never guesses: a login form with only username/password gets nothing', async () => {
    const fill = await load('<input id="u" name="username" type="text"><input id="p" type="password" name="password" autocomplete="current-password">');
    expect(fill('123456')).toEqual({ ok: false, reason: 'no-input' });
    expect(val('#u')).toBe('');
    expect(val('#p')).toBe('');
  });

  it('does not treat an ordinary search/text box as an OTP field', async () => {
    const fill = await load('<input id="s" type="search" placeholder="Search…">');
    expect(fill('123456').ok).toBe(false);
    expect(val('#s')).toBe('');
  });

  it('fills a password-type input only when it is explicitly an OTP box', async () => {
    const fill = await load('<input id="pw" type="password" name="password"><input id="pin" type="password" name="otp_code">');
    expect(fill('654321')).toEqual({ ok: true });
    expect(val('#pin')).toBe('654321');
    expect(val('#pw')).toBe('');
  });

  it('ignores hidden and disabled fields', async () => {
    const fill = await load('<input id="h" autocomplete="one-time-code" hidden><input id="d" name="otp" disabled><input id="ok" name="verification_code">');
    expect(fill('999000')).toEqual({ ok: true });
    expect(val('#ok')).toBe('999000');
    expect(val('#h')).toBe('');
  });

  it('spreads the code across one-digit-per-box layouts', async () => {
    const boxes = Array.from({ length: 6 }, (_, i) => `<input class="d" id="d${i}" maxlength="1" inputmode="numeric">`).join('');
    const fill = await load(`<form><input id="email" name="email">${boxes}</form>`);
    expect(fill('482916')).toEqual({ ok: true });
    expect(Array.from(document.querySelectorAll<HTMLInputElement>('.d')).map((i) => i.value).join('')).toBe('482916');
    expect(val('#email')).toBe('');
  });

  it('fires input + change events so frameworks notice', async () => {
    const fill = await load('<input id="o" autocomplete="one-time-code">');
    const seen: string[] = [];
    const el = document.querySelector('#o')!;
    el.addEventListener('input', () => seen.push('input'));
    el.addEventListener('change', () => seen.push('change'));
    fill('000111');
    expect(seen).toEqual(['input', 'change']);
  });

  it('reports no-input on pages without fields', async () => {
    const fill = await load('<h1>nothing</h1>');
    expect(fill('000000')).toEqual({ ok: false, reason: 'no-input' });
  });
});
