// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// THE INPUT A REAL DEVICE PRODUCES, as CDP calls (OT3-326). The harness drives Chrome through
// DevTools; a key typed with Input.dispatchKeyEvent is a trusted key, but a Japanese or Chinese
// input method is not a stream of keys: Chrome's IME path sends a keydown with keyCode 229 for
// each keystroke, then a composition update (compositionstart/update, input with isComposing),
// and the candidate the player picks is COMMITTED as text (compositionend). Input.imeSetComposition
// and Input.insertText enter that same path inside the renderer, so the page sees exactly what an
// IME gives it. Pure builders, so server/test/harness-input.test.ts pins the message shapes
// without a browser; mp-harness.mjs sends them.
//
// Measured on Chromium 157 headless (2026-11-28, a scratch page): the keydown arrives as
// key=Process keyCode=229 (isComposing false on the first, true after), the update fires
// compositionupdate + input (isComposing true) with the field holding the preedit, the commit
// fires compositionend with the committed text, and an empty composition cancels (compositionend
// with no data, the preedit removed). The keyup carries the real key (keyCode 87 for W), as on
// Windows and macOS.

export const IME_KEYCODE = 229;

/** A letter key as the keyboard reports it: 'w' -> { key:'w', code:'KeyW', keyCode:87 }. */
export function letterKey(ch) {
  const c = String(ch);
  if (!/^[a-z]$/.test(c)) throw new Error(`letterKey: one lowercase letter a-z, got ${JSON.stringify(c)}`);
  const up = c.toUpperCase();
  return { key: c, code: `Key${up}`, keyCode: up.charCodeAt(0) };
}

/** The other keys an IME uses: convert, commit, cancel, pick a numbered candidate. */
export const IME_KEYS = {
  space: { key: ' ', code: 'Space', keyCode: 32 },
  enter: { key: 'Enter', code: 'Enter', keyCode: 13 },
  escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  digit1: { key: '1', code: 'Digit1', keyCode: 49 },
};

/** ONE IME keystroke's CDP calls, in order: the keydown (keyCode 229), what the IME does with it,
 *  the keyup (the real key). `step` is a key ({ key, code, keyCode }) plus exactly one of
 *    text      the composition after this key (an update: a new preedit, or a candidate)
 *    commit    the text committed (the candidate chosen; ends the composition)
 *    cancel    true: the composition is thrown away (Esc in the candidate window)
 *  and optionally
 *    selection [start, end] inside `text`: the highlighted clause (default: the caret at the end)
 *    downKey   the keydown's `key` value: 'Process' (Windows, ChromeOS, Linux; the default) or
 *              the key itself (macOS reports key=Enter keyCode=229 for the commit Enter). */
export function imeStep(step) {
  const s = step ?? {};
  if (!s.code || typeof s.code !== 'string') throw new Error('imeStep: a physical key `code` (KeyW, Space, Enter, ...)');
  if (typeof s.key !== 'string' || !Number.isInteger(s.keyCode)) throw new Error(`imeStep ${s.code}: the keyup's key and keyCode`);
  const acts = ['text', 'commit', 'cancel'].filter((k) => s[k] !== undefined && s[k] !== false);
  if (acts.length !== 1) throw new Error(`imeStep ${s.code}: exactly one of text / commit / cancel (got ${acts.join(', ') || 'none'})`);
  const down = { type: 'keyDown', key: s.downKey ?? 'Process', code: s.code,
    windowsVirtualKeyCode: IME_KEYCODE, nativeVirtualKeyCode: IME_KEYCODE };
  const up = { type: 'keyUp', key: s.key, code: s.code, windowsVirtualKeyCode: s.keyCode, nativeVirtualKeyCode: s.keyCode };
  let ime;
  if (s.commit !== undefined) {
    ime = { method: 'Input.insertText', params: { text: String(s.commit) } };
  } else if (s.cancel) {
    ime = { method: 'Input.imeSetComposition', params: { text: '', selectionStart: 0, selectionEnd: 0 } };
  } else {
    const t = String(s.text);
    if (!t) throw new Error(`imeStep ${s.code}: an empty update is a cancel; say cancel: true`);
    const [a, b] = s.selection ?? [t.length, t.length];
    if (!(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && a <= b && b <= t.length)) {
      throw new Error(`imeStep ${s.code}: selection [${a}, ${b}] outside "${t}"`);
    }
    ime = { method: 'Input.imeSetComposition', params: { text: t, selectionStart: a, selectionEnd: b } };
  }
  return [{ method: 'Input.dispatchKeyEvent', params: down }, ime, { method: 'Input.dispatchKeyEvent', params: up }];
}

/** Romaji or pinyin typed into an IME: one update per letter, each with the preedit it shows.
 *  `letters` 'watashi', `preedits` ['w', 'わ', 'わt', 'わた', 'わたs', 'わたsh', 'わたし']. */
export function imeTyping(letters, preedits) {
  const ls = [...String(letters)];
  if (!Array.isArray(preedits) || preedits.length !== ls.length) {
    throw new Error(`imeTyping: one preedit per letter (${ls.length} letters, ${preedits?.length ?? 0} preedits)`);
  }
  return ls.map((ch, i) => ({ ...letterKey(ch), text: preedits[i] }));
}
