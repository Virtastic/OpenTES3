// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-294: the downed overlay in play/index.html. Its markup, CSS and JS each sit in ONE
// delimited block (other work edits the boot parts of the page in parallel); the timer math is
// extracted and executed; scope resolution for the whole page is pagescope.test.ts's job.
// OT3-296: the panel, its timers, the reviver's prompt and hold and the protection line are the
// engine's (reviveui.lua); the page keeps the vignette, the live region and a screen-reader timer,
// the keys / gamepad, and the touch controls (Give up, Help, the revive button).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { STRINGS, format } from '../src/l10n';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

function block(kind: string): string {
  const re = new RegExp(`OT3-294 DOWNED ${kind}: BEGIN([\\s\\S]*?)OT3-294 DOWNED ${kind}: END`, 'g');
  const all = [...html.matchAll(re)];
  assert.equal(all.length, 1, `exactly one ${kind} block`);
  return all[0]![1]!;
}

test('downed overlay: one markup, one CSS and one JS block, each delimited', opts, () => {
  for (const k of ['MARKUP', 'CSS', 'JS']) block(k);
  const mk = block('MARKUP');
  for (const id of ['omw-revive', 'omw-rv-btn', 'omw-rv-txt', 'omw-downed', 'omw-dn-bleed', 'omw-dn-giveup', 'omw-dn-help', 'omw-dn-live']) {
    srcMatch(mk, new RegExp(`id="${id}"`), `#${id} present`);
  }
  // OT3-296: the visual HUD is the engine's; none of the page's own copy of it is left.
  for (const id of ['omw-rv-ring', 'omw-rv-msg', 'omw-dn-hold', 'omw-dn-who', 'omw-dn-why', 'omw-protect']) {
    srcNoMatch(html, new RegExp(`id="${id}"`), `#${id} removed`);
  }
  srcNoMatch(mk, /<svg|<h2/, 'no rings and no visible title');
  srcMatch(mk, /<span class="omw-sr" id="omw-downed-title"/, 'the title is for screen readers only');
  srcMatch(mk, /<span class="omw-sr" id="omw-dn-bleed" role="timer"/, 'and the bleed-out timer');
  srcMatch(mk, /id="omw-dn-live" role="status" aria-live="polite"/, 'state changes are announced politely');
  srcMatch(mk, /<button type="button" id="omw-dn-giveup"/, 'give up is a real (focusable) button');
  srcMatch(mk, /<button type="button" id="omw-dn-help"/, 'help is a real (focusable) button');
  srcMatch(mk, /You are down/);
  // every id the JS block looks up exists in the markup block
  for (const m of block('JS').matchAll(/dnEl\('([\w-]+)'\)/g)) srcMatch(mk, new RegExp(`id="${m[1]}"`), `#${m[1]} exists`);
});

test('downed overlay CSS: reduced motion, phone width, no colour-only cue', opts, () => {
  const css = block('CSS');
  srcMatch(css, /@media \(prefers-reduced-motion: reduce\)\{\s*#omw-downed, #omw-downed \*, #omw-revive, #omw-revive \*\{ animation:none !important; transition:none !important; \}/);
  srcMatch(css, /width:min\(420px, calc\(100vw - 32px\)\)/, 'fits a phone with a 16px gutter');
  srcMatch(css, /grayscale\(1\) brightness\(\.7\)/, 'edges are desaturated and darkened');
  srcNoMatch(css, /@keyframes/, 'nothing pulses');
  srcMatch(css, /min-height:44px/, 'touch-sized buttons');
});

test('downed overlay JS: fed by the downed mirror, commands through the bridge', opts, () => {
  const js = block('JS');
  srcMatch(js, /raw = m\.downed \|\| ''/, 'reads window.omw.state.downed (the existing bridge)');
  srcMatch(js, /cmd\('downed:giveup'\)/);
  srcMatch(js, /cmd\('downed:help'\)/);
  srcMatch(js, /root\.classList\.toggle\('on', !!s\)/, 'no self in the snapshot = no overlay');
  srcMatch(js, /navigator\.getGamepads/, 'gamepad: hold Y gives up, X calls for help');
});

test('downed overlay math: timers animate from the snapshot, holds fire once', opts, () => {
  const m = /\/\*DOWNEDMATH\*\/([\s\S]*?)\/\*END DOWNEDMATH\*\//.exec(html);
  assert.ok(m, 'math block present');
  const { dnLeft, dnHoldStep } = new Function(`${m[1]}; return { dnLeft, dnHoldStep };`)() as {
    dnLeft(ms: number, seenAt: number, now: number, paused: boolean): number;
    dnHoldStep(h: { at: number; fired: boolean }, held: boolean, now: number, ms: number): string;
  };
  assert.equal(dnLeft(30000, 1000, 4000, false), 27000, 'runs down from when it was seen');
  assert.equal(dnLeft(30000, 1000, 9000, true), 30000, 'paused while held');
  assert.equal(dnLeft(1000, 0, 5000, false), 0, 'never negative');
  const h = { at: 0, fired: false };
  assert.equal(dnHoldStep(h, true, 100, 2000), 'holding');
  assert.equal(dnHoldStep(h, true, 1500, 2000), 'holding');
  assert.equal(dnHoldStep(h, false, 1600, 2000), 'idle', 'letting go resets');
  assert.equal(dnHoldStep(h, true, 1700, 2000), 'holding');
  assert.equal(dnHoldStep(h, true, 3700, 2000), 'fire', 'two full seconds');
  assert.equal(dnHoldStep(h, true, 3800, 2000), 'done', 'fires once');
});

test('OT3-278 give-up hold: timed by the key/button events, not by how often a frame sampled it', opts, () => {
  const m = /\/\*DOWNEDMATH\*\/([\s\S]*?)\/\*END DOWNEDMATH\*\//.exec(html)!;
  const { dnHoldStep, dnHoldPress, dnHoldRelease } = new Function(`${m[1]}; return { dnHoldStep, dnHoldPress, dnHoldRelease };`)() as {
    dnHoldStep(h: { at: number; fired: boolean }, held: boolean, now: number, ms: number): string;
    dnHoldPress(h: { at: number; fired: boolean }, now: number): void;
    dnHoldRelease(h: { at: number; fired: boolean }, now: number, ms: number): string;
  };
  // s205 (2026-11-12): frames ~600 ms apart, G held 2.4 s. Key down at 1000 (performance.now()
  // is never 0), frames at 1550, 2150, 2750, key up at 3400 before the 3350 frame ran: the frame
  // loop alone saw 1.2 s of it (1550..2750) and never fired.
  const h = { at: 0, fired: false };
  dnHoldPress(h, 1000);
  for (const t of [1550, 2150, 2750]) assert.equal(dnHoldStep(h, true, t, 2000), 'holding', `frame at ${t}`);
  assert.equal(dnHoldRelease(h, 3400, 2000), 'fire', 'the release after 2.4 s gives up');
  assert.equal(dnHoldStep(h, false, 3950, 2000), 'idle', 'and the next frame resets the hold');
  assert.equal(h.at, 0);
  // a short press does not
  dnHoldPress(h, 5000);
  assert.equal(dnHoldRelease(h, 6500, 2000), 'idle', '1.5 s is not a give-up');
  dnHoldStep(h, false, 6600, 2000);
  // the frame loop got there first: the release does not fire a second time
  dnHoldPress(h, 10000);
  assert.equal(dnHoldStep(h, true, 12100, 2000), 'fire');
  assert.equal(dnHoldRelease(h, 12500, 2000), 'idle', 'fires once');
  // a repeat keydown (auto-repeat) does not restart the clock
  dnHoldStep(h, false, 13000, 2000);
  dnHoldPress(h, 14000);
  dnHoldPress(h, 15000);
  assert.equal(dnHoldRelease(h, 16000, 2000), 'fire', 'timed from the first press');
  const js = block('JS');
  // Finding 1738: which key it is goes by the printed letter; the release is that same key's, by its place on the keyboard.
  srcMatch(js, /if \(k === 'giveup'\)\{[^\n]*dn\.keyG = e\.code \|\| 'g'; dnHoldPress\(dn\.give, performance\.now\(\)\); \}/, 'G down starts the clock');
  srcMatch(js, /if \(dn\.keyG && dn\.keyG === \(e\.code \|\| 'g'\)\)\{ dnGiveRelease\(\); dn\.keyG = false; \}/, 'G up may fire');
  srcMatch(js, /gb\.addEventListener\('pointerup', function\(e\)\{ if \(e\.pointerId !== dn\.gPtr\) return; dn\.gPtr = null; if \(dn\.btnG\) dnGiveRelease\(\); dn\.btnG = false; \}\);/, 'the button too, for its own pointer only');
});

test('revivers: the button\'s words and the live region from the server, settings', opts, () => {
  const js = block('JS');
  srcMatch(js, /pageT\(dn\.snap\.mode === 'toggle' \? 'page\.rv\.prompt_press' : 'page\.rv\.prompt_hold', \{ name: esc\(pr\.name\) \}\)/, 'the prompt names the downed player');
  // OT3-944: the English is the string table's, word for word what the page said before.
  assert.equal(format(STRINGS.en['page.rv.prompt_hold']!, { name: 'Ann' }), 'Hold <kbd>Activate</kbd> to revive Ann<span class="tap"> (or hold here)</span>');
  assert.equal(format(STRINGS.en['page.rv.prompt_press']!, { name: 'Ann' }), 'Press <kbd>Activate</kbd> to revive Ann<span class="tap"> (or tap here)</span>');
  srcMatch(js, /if \(rv && rv\.state === 'holding'\) t = /, '"Reviving" only once the server said the hold started');
  // The body markers moved into the engine UI (nameplates.lua): no HTML marker layer, no bridge value.
  srcNoMatch(html, /omw-dn-marks|downedMarks/, 'no HTML body markers left on the page');
  srcMatch(js, /localStorage\.getItem\('opentes3\.reviveMode'\)/);
  srcMatch(js, /cmd\('revive:' \+ m\)/);
  // the hook outside the block is one call (OT3-296: the party frame and compass hooks went with them)
  srcMatch(html, /dnSettingsRow\(sec\); \/\/ OT3-294/);
  srcNoMatch(html, /dnPartySig|dnPartyTag|dnIsDown|dnCompassMarks/);
});

// OT3-294 touch (OT3-296): the revive prompt is a real button driven by pointer events.
function rvMath() {
  const m = /\/\*RVBTN\*\/([\s\S]*?)\/\*END RVBTN\*\//.exec(html)!;
  const pageT = (c: string, a?: Record<string, string>) => format(STRINGS.en[c] ?? c, a); // OT3-944: the page's translator, English
  return new Function('pageT', `${m[1]}; return { dnRvLabel, dnRvHold };`)(pageT) as {
    dnRvLabel(rv: { name: string } | null, pr: { name: string } | null, mode: string, pressed: boolean): string;
    dnRvHold(send: (c: string) => void): { ptr: number | null; key: boolean; sent: boolean; press(): boolean; release(cause: string, force?: boolean): boolean };
  };
}

test('touch revive: the prompt is a button of at least 44x44 that the locked mouse never hits', opts, () => {
  const mk = block('MARKUP'), css = block('CSS');
  srcMatch(mk, /<div id="omw-revive" aria-hidden="true">\s*<button type="button" id="omw-rv-btn" hidden>/, 'a real button, hidden until there is a prompt');
  srcMatch(mk, /<span class="txt" id="omw-rv-txt" aria-hidden="true">/, 'its name comes from aria-label, not the kbd text');
  srcMatch(css, /#omw-rv-btn\{ pointer-events:auto;[^}]*min-width:44px; min-height:44px;[^}]*touch-action:none;/);
  srcMatch(css, /#omw-revive\{[^}]*pointer-events:none;/, 'only the button takes input, not the whole prompt area');
  const js = block('JS');
  srcMatch(js, /if \(document\.pointerLockElement \|\| dnRv\.ptr !== null \|\| \(e\.pointerType === 'mouse' && e\.button !== 0\)\) return;/, 'mouse-look and a second finger are ignored');
  srcMatch(js, /releasePointerCapture\(e\.pointerId\)/, 'sliding off is a pointerleave');
  for (const [ev, cause] of [['pointerup', 'released'], ['pointerleave', 'left'], ['pointercancel', 'pointercancel']]) {
    srcMatch(js, new RegExp(`b\\.addEventListener\\('${ev}', up\\('${cause}'\\)\\);`), `${ev} lets go as ${cause}`);
  }
  srcMatch(js, /if \(document\.hidden\) lost\('hidden'\)/);
  srcMatch(js, /window\.addEventListener\('blur', function\(\)\{ lost\('blur'\); \}\);/);
  srcMatch(js, /dnRvButton\(rv, pr && !dnSelf\(\) \? pr : null\);/, 'a downed player gets no revive button');
  srcMatch(js, /var dnRv = dnRvHold\(function\(c\)\{ cmd\(c\); \}\);/, 'through the page->Lua command bridge');
});

test('touch revive: accessible names name the downed player, per mode', opts, () => {
  const { dnRvLabel } = rvMath();
  assert.equal(dnRvLabel(null, { name: 'Ann' }, 'hold', false), 'Hold to revive Ann');
  assert.equal(dnRvLabel(null, { name: 'Ann' }, 'toggle', false), 'Press to revive Ann');
  assert.equal(dnRvLabel({ name: 'Ann' }, null, 'hold', true), 'Reviving Ann. Release to stop.');
  assert.equal(dnRvLabel({ name: 'Ann' }, null, 'toggle', false), 'Reviving Ann. Press to stop.');
  assert.equal(dnRvLabel(null, null, 'hold', false), '');
});

test('touch revive: press, release and cancel paths send one command each, no double start', opts, () => {
  const { dnRvHold } = rvMath();
  const sent: string[] = [];
  const h = dnRvHold((c) => sent.push(c));
  assert.equal(h.press(), true);
  assert.equal(h.press(), false, 'a second press (the key, another finger) while pressed sends nothing');
  assert.deepEqual(sent, ['revive:press']);
  assert.equal(h.release('released'), true);
  assert.equal(h.release('released'), false, 'a second release sends nothing');
  assert.deepEqual(sent, ['revive:press', 'revive:release:released']);
  for (const cause of ['left', 'pointercancel', 'hidden', 'blur']) {
    sent.length = 0;
    h.press(); h.release(cause);
    assert.deepEqual(sent, ['revive:press', `revive:release:${cause}`], cause);
  }
  // toggle: tap (press+release) starts; the hold runs with nothing pressed; losing the page still stops it
  sent.length = 0;
  h.press(); h.release('released');
  assert.equal(h.release('hidden'), false, 'not pressed, not forced: nothing');
  assert.equal(h.release('hidden', true), true, 'forced while a hold runs: let go');
  assert.deepEqual(sent, ['revive:press', 'revive:release:released', 'revive:release:hidden']);
  // the Lua side keeps the press ahead of the mode match ('press' is no mode)
  const lua = readFileSync(new URL('../../openmw/files/data/scripts/mp/player.lua', import.meta.url), 'utf8');
  assert.ok(lua.indexOf("cmd == 'revive:press'") > 0 && lua.indexOf("cmd == 'revive:press'") < lua.indexOf("cmd:match('^revive:(%a+)$')"));
});
