// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1940 to 1946: the page's own windows over the game on small and scaled screens (1366x768 at 125 and
// 150 %, 1280x720) and by keyboard and controller. The sizes were measured in Chromium; here the rules and the key blocks are held.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (f: string) => { const u = new URL('../../play/' + f, import.meta.url); return existsSync(u) ? readFileSync(u, 'utf8') : ''; };
const html = read('index.html');
const opts = html === '' ? { skip: 'play/ is not part of the server image' } : {};
/** Every declaration the page's own style gives `selector`, the last one of a property counts. */
function css(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of html.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|[}\n])([^{}\n@]*)\{([^{}]*)\}/g)) {
    if (!m[1]!.split(',').some((s) => s.trim() === selector)) continue;
    for (const d of m[2]!.split(/;(?![^(]*\))/)) { const i = d.indexOf(':'); if (i > 0) out[d.slice(0, i).trim()] = d.slice(i + 1).trim(); }
  }
  return out;
}
const block = (name: string) => { const m = new RegExp(`/\\*${name}\\*/([\\s\\S]*?)/\\*END ${name}\\*/`).exec(html); assert.ok(m, `the ${name} block`); return m[1]!; };

test('1940: the open chat stays on the screen, and its channel tabs take a second line', opts, () => {
  assert.match(css('#omw-chat.active')['max-height'] ?? '', /^calc\(100vh - .*--omw-hud-reserve-b/, 'no higher than what is above the HUD');
  assert.equal(css('#omw-chat.active .feed')['min-height'], '0', 'the feed gives way');
  assert.equal(css('#omw-chat .bar')['flex'], 'none', 'the tabs, the field and the x do not');
  assert.equal(css('#omw-chat .chans')['flex-wrap'], 'wrap');
});

test('1941: a message box taller than the screen can be scrolled to its buttons', opts, () => {
  for (const [sheet, box] of [['#omw-ask', '#omw-ask .panel'], ['#omw-uname', '#omw-uname .panel'], ['#omw-tour', '#omw-tour .panel'], ['.omw-modal', '.omw-modal .omw-box']] as const) {
    assert.equal(css(sheet)['overflow-y'], 'auto', sheet);
    assert.equal(css(box)['margin'], 'auto', `${box}: centring alone cuts the top off, where no scrolling reaches`);
  }
  const p = css('#omw-ask p');
  assert.ok(p['overflow-y'] === 'auto' && /100vh/.test(p['max-height'] ?? ''), 'a long list scrolls above Cancel and Accept');
});

type Ev = { key: string; code?: string; type: string; target: unknown; shiftKey?: boolean; repeat?: boolean; stopped: number; prevented: number; stopImmediatePropagation(): void; preventDefault(): void };
const ev = (key: string, target: unknown, more: Partial<Ev> = {}): Ev => ({ key, type: 'keydown', target, stopped: 0, prevented: 0,
  stopImmediatePropagation() { this.stopped++; }, preventDefault() { this.prevented++; }, ...more });

test('1942: a box that ends or holds up a session has the keyboard: Tab stays in it, Enter and Space press', opts, () => {
  const make = new Function('isEditable', 'toggleLog', `${block('BOXKEYS')}; return { omwBox, omwBoxKey };`);
  const { omwBox, omwBoxKey } = make((t: { tagName?: string }) => t.tagName === 'INPUT', () => {});
  let focus: unknown = null;
  const btn = (n: string) => ({ n, disabled: false, offsetParent: {}, focus() { focus = this; } });
  const a = btn('Reload'), b = btn('Back to your characters'), canvas = {};
  const box = { id: 'mp-error-modal', omwAt: 0, contains: (t: unknown) => t === a || t === b, querySelectorAll: () => [a, b], classList: { contains: () => false } };
  const doc = (id: string, el: unknown) => ({ getElementById: (i: string) => (i === id ? el : null) });
  assert.equal(omwBox(doc('mp-error-modal', box)), box);
  assert.equal(omwBox(doc('omw-fatal', box)), box);
  assert.equal(omwBox(doc('lkwiz', box)), null, 'the upload is in the page all the time and shown by a class');
  const press = (key: string, t: unknown, now = 5000, more = {}) => { const e = ev(key, t, more); omwBoxKey(e, box, now, {}); assert.equal(e.stopped, 1, `${key} never reaches the chat or the game`); return e; };
  assert.equal(press('Enter', a).prevented, 0, 'the button is pressed');
  assert.equal(press(' ', b).prevented, 0);
  assert.equal(press(' ', a, 400).prevented, 1, 'a key still being used in the game does not answer it');
  assert.equal(press('Enter', a, 5000, { repeat: true }).prevented, 1);
  assert.equal(press('Enter', canvas).prevented, 1);
  press('Tab', canvas); assert.equal(focus, a, 'Tab finds the box');
  press('Tab', b); assert.equal(focus, a, 'and stays in it');
  press('Tab', a, 5000, { shiftKey: true }); assert.equal(focus, b);
  assert.equal(press('Tab', a).prevented, 0, 'between its buttons the browser goes by itself');
  // Before the guards that take Tab and the engine's focus, on the same node.
  assert.ok(html.indexOf('omwBoxKey(e, box, Date.now(), boxKeys)') < html.indexOf("if (e.key === 'Tab'){ e.preventDefault(); return; }"));
});

test('1943: Enter and Space press the button of Social that has the focus; Enter on Cancel is Cancel', opts, () => {
  const own = new Function(`${block('OWNBUTTON')}; return omwOwnButton;`)() as (e: unknown) => boolean;
  const btn = (id: string, win: string) => { const b = { id, closest: (s: string) => (s === 'button' ? b : s.split(', ').includes(win) ? {} : null) }; return b; };
  assert.equal(own({ key: 'Enter', target: btn('', '#omw-social') }), true, 'Accept, Invite, a section');
  assert.equal(own({ key: ' ', target: btn('', '#omw-social') }), true);
  assert.equal(own({ key: 'Enter', target: btn('omw-tour-next', '#omw-tour') }), true);
  assert.equal(own({ key: 'Enter', target: btn('omw-social-close', '#omw-social') }), false, 'the x has the focus unasked: Enter is the chat, as before');
  assert.equal(own({ key: 'Enter', target: btn('', '#omw-chat') }), false);
  assert.equal(own({ key: 'o', target: btn('', '#omw-social') }), false);
  assert.equal(own({ key: 'Enter', target: { closest: () => null } }), false);
  const at = html.indexOf('if (omwOwnButton(e))');
  assert.ok(at > 0 && at < html.indexOf('var act = omwKeyRoute(e,'), 'asked before the chat takes the Enter');
  const from = html.indexOf('  function askConfirm('), ask = html.slice(from, html.indexOf('\n  function showNotice(', from));
  assert.match(ask, /a === 'yes' && document\.activeElement === no\) a = 'no'/);
  assert.match(ask, /else yes\.focus\(/, 'the ring is on what Enter does');
});

test('1944: a letter stays in its window: a long word breaks, the subject is shown whole', opts, () => {
  assert.equal(css('#omw-social .content')['overflow-wrap'], 'break-word');
  assert.equal(css('#omw-social .card[data-mail] .nm')['white-space'], 'normal');
});

test('1945: Escape answers "Delete this character?" with no', opts, () => {
  const page = read('launcher.html'), at = page.indexOf('function confirmDelete(c){'), code = page.slice(at, page.indexOf('async function load()', at));
  const el = () => ({ classList: { on: false, add() { this.on = true; }, remove() { this.on = false; } }, focus() {}, textContent: '', className: '', disabled: false, onclick: null as null | ((e: unknown) => void) });
  const els: Record<string, ReturnType<typeof el>> = {}, $ = (id: string) => (els[id] ??= el());
  const keys = new Set<(e: { key: string }) => void>();
  const doc = { addEventListener: (_: string, f: never) => keys.add(f), removeEventListener: (_: string, f: never) => keys.delete(f) };
  const open = new Function('$', 'document', `${code}; return confirmDelete;`)($, doc) as (c: { name: string; id: string }) => void;
  const key = (k: string) => [...keys].forEach((f) => f({ key: k }));
  open({ name: 'Ann', id: '1' });
  key('a'); assert.ok($('cd-bd').classList.on);
  key('Escape'); assert.ok(!$('cd-bd').classList.on, 'closed, nothing deleted');
  open({ name: 'Bob', id: '2' });
  $('cd-bd').onclick!({ target: $('cd-bd') }); assert.ok(!$('cd-bd').classList.on, 'a click beside it too');
  assert.equal(keys.size, 0, 'and it stops listening');
});

test('1942, 1943: a key held in the game when a box takes the keyboard comes up in the game', opts, () => {
  const omwBoxKey = new Function('isEditable', 'toggleLog', `${block('BOXKEYS')}; return omwBoxKey;`)(() => false, () => {});
  const box = { id: 'omw-uname', contains: () => true, querySelectorAll: () => [] }, taken = {};
  const go = (type: string, code: string, repeat = false) => { const e = ev(code, {}, { type, code, repeat }); omwBoxKey(e, box, 5000, taken); return e.stopped; };
  assert.equal(go('keydown', 'KeyW', true), 1, 'the repeats of a held W are not the game\'s any more');
  assert.equal(go('keyup', 'KeyW'), 0, 'but the game hears it come up');
  assert.equal(go('keydown', 'KeyA'), 1); assert.equal(go('keydown', 'KeyA', true), 1);
  assert.equal(go('keyup', 'KeyA'), 1, 'a key of the box is the box\'s to its end');
  // The confirmation and Social's buttons: the same rule in the page's main handler.
  const own: Record<string, number> = {}, mark = new Function(`${block('OWNKEYS')}; return omwOwnKey;`)() as (o: object, e: object) => void;
  mark(own, { code: 'KeyW', repeat: true }); assert.deepEqual(own, {});
  mark(own, { code: 'Space', repeat: false }); assert.deepEqual(own, { Space: 1 });
  assert.ok(!html.includes('ownKeys[e.code] = 1'), 'nothing takes a key any other way');
});

test('1946: B on a controller closes the window on top, A answers a message box', opts, () => {
  const { omwPadStep, omwPadButton } = new Function(`${block('PADBOX')}; return { omwPadStep, omwPadButton };`)();
  const pads = (...down: number[]) => [null, { buttons: [0, 1, 2, 3].map((i) => ({ pressed: down.includes(i) })) }];
  let s = omwPadStep({ a: true, b: true }, pads(1)); assert.equal(s.act, null, 'held since before');
  s = omwPadStep(s, pads()); s = omwPadStep(s, pads(1)); assert.equal(s.act, 'close');
  s = omwPadStep(s, pads(1)); assert.equal(s.act, null, 'once for each press');
  s = omwPadStep(omwPadStep(s, pads()), pads(0)); assert.equal(s.act, 'press');
  assert.equal(omwPadStep(s, []).act, null, 'no controller');
  const b = { tagName: 'BUTTON' }, first = {}, dlg = (id: string, omwAt = 0) => ({ id, omwAt, contains: (x: unknown) => x === b, querySelector: () => first });
  assert.equal(omwPadButton(dlg('omw-ask'), b, 5000), b, 'what has the ring');
  assert.equal(omwPadButton(dlg('omw-ask'), {}, 5000), null);
  assert.equal(omwPadButton(dlg('omw-tour'), b, 5000), first, 'Next');
  assert.equal(omwPadButton(dlg('mp-error-modal'), {}, 5000), first);
  assert.equal(omwPadButton(dlg('mp-error-modal', 4500), b, 5000), null, 'not before it can be read');
  assert.equal(omwPadButton(dlg('omw-social'), b, 5000), null);
  assert.equal(omwPadButton(null, b, 5000), null);
});

test('1947: a narrow window: the sides of a trade and a row of Settings break, nothing runs out sideways', opts, () => {
  assert.match(html, /#omw-social \.sides\{ display:grid; grid-template-columns:repeat\(auto-fit, minmax\(min\(210px, 100%\), 1fr\)\)/);
  assert.match(html, /var cols = el\('div','sides'\);/);
  assert.ok(!html.includes('grid-template-columns:1fr 1fr'), 'a fixed pair of columns is as wide as its longest word');
  assert.match(html, /#omw-social \.setrow\{ display:flex; flex-wrap:wrap;/);
  assert.match(html, /#omw-social \.seg\{ display:inline-flex; flex-wrap:wrap;/);
});

test('1948: on a touch screen the close buttons and the fields are a finger wide, the tabs where there is room', opts, () => {
  const at = html.indexOf('/* Finding 1948'), rules = html.slice(at, html.indexOf('/* CONFIRMATION', at));
  assert.match(rules, /@media \(any-pointer:coarse\)\{\s*#omw-social \.x, #omw-tour \.x\{ width:44px; height:44px; min-height:44px; \}/);
  assert.match(rules, /@media \(any-pointer:coarse\) and \(min-height:500px\)\{ #omw-chat \.chan\{ min-height:36px; \} \}/);
  for (const rule of ['#omw-social .x{ width:30px', '#omw-tour .x{ position:absolute', '#omw-chat .chan{ padding'])
    assert.ok(html.indexOf(rule) > 0 && html.indexOf(rule) < at, `${rule} comes before it, or it would win`);
});
