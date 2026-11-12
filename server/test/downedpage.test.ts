// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-294: the downed overlay in play/index.html. Its markup, CSS and JS each sit in ONE
// delimited block (other work edits the boot parts of the page in parallel); the timer math is
// extracted and executed; scope resolution for the whole page is pagescope.test.ts's job.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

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
  for (const id of ['omw-revive', 'omw-rv-ring', 'omw-rv-txt', 'omw-rv-msg', 'omw-downed', 'omw-dn-bleed', 'omw-dn-hold', 'omw-dn-who', 'omw-dn-why', 'omw-dn-giveup', 'omw-dn-help', 'omw-protect', 'omw-dn-live']) {
    assert.match(mk, new RegExp(`id="${id}"`), `#${id} present`);
  }
  assert.match(mk, /id="omw-dn-live" role="status" aria-live="polite"/, 'state changes are announced politely');
  assert.match(mk, /<button type="button" id="omw-dn-giveup"/, 'give up is a real (focusable) button');
  assert.match(mk, /<button type="button" id="omw-dn-help"/, 'help is a real (focusable) button');
  assert.match(mk, /You are down/);
  // every id the JS block looks up exists in the markup block
  for (const m of block('JS').matchAll(/dnEl\('([\w-]+)'\)/g)) assert.match(mk, new RegExp(`id="${m[1]}"`), `#${m[1]} exists`);
});

test('downed overlay CSS: reduced motion, phone width, no colour-only cue', opts, () => {
  const css = block('CSS');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\{\s*#omw-downed, #omw-downed \*, #omw-protect, #omw-revive, #omw-revive \*\{ animation:none !important; transition:none !important; \}/);
  assert.match(css, /width:min\(420px, calc\(100vw - 32px\)\)/, 'fits a phone with a 16px gutter');
  assert.match(css, /grayscale\(1\) brightness\(\.7\)/, 'edges are desaturated and darkened');
  assert.doesNotMatch(css, /@keyframes/, 'nothing pulses');
  assert.match(css, /min-height:44px/, 'touch-sized buttons');
});

test('downed overlay JS: fed by the downed mirror, commands through the bridge', opts, () => {
  const js = block('JS');
  assert.match(js, /raw = m\.downed \|\| ''/, 'reads window.omw.state.downed (the existing bridge)');
  assert.match(js, /cmd\('downed:giveup'\)/);
  assert.match(js, /cmd\('downed:help'\)/);
  assert.match(js, /root\.classList\.toggle\('on', !!s\)/, 'no self in the snapshot = no overlay');
  assert.match(js, /navigator\.getGamepads/, 'gamepad: hold Y gives up, X calls for help');
});

test('downed overlay math: timers animate from the snapshot, holds fire once', opts, () => {
  const m = /\/\*DOWNEDMATH\*\/([\s\S]*?)\/\*END DOWNEDMATH\*\//.exec(html);
  assert.ok(m, 'math block present');
  const { dnLeft, dnRing, dnHoldStep, DN_CIRC } = new Function(`${m[1]}; return { dnLeft, dnRing, dnHoldStep, DN_CIRC };`)() as {
    dnLeft(ms: number, seenAt: number, now: number, paused: boolean): number;
    dnRing(frac: number): number;
    dnHoldStep(h: { at: number; fired: boolean }, held: boolean, now: number, ms: number): string;
    DN_CIRC: number;
  };
  assert.equal(dnLeft(30000, 1000, 4000, false), 27000, 'runs down from when it was seen');
  assert.equal(dnLeft(30000, 1000, 9000, true), 30000, 'paused while held');
  assert.equal(dnLeft(1000, 0, 5000, false), 0, 'never negative');
  assert.equal(dnRing(1), 0);
  assert.equal(dnRing(0), DN_CIRC);
  assert.equal(dnRing(2), 0, 'clamped');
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
  assert.match(js, /dn\.keyG = true; dnHoldPress\(dn\.give, performance\.now\(\)\);/, 'G down starts the clock');
  assert.match(js, /=== 'g'\)\{ if \(dn\.keyG\) dnGiveRelease\(\); dn\.keyG = false; \}/, 'G up may fire');
  assert.match(js, /gb\.addEventListener\('pointerup', function\(\)\{ if \(dn\.btnG\) dnGiveRelease\(\); dn\.btnG = false; \}\);/, 'the button too');
});

test('revivers: prompt, centre ring from the server, markers, party frame, compass, settings', opts, () => {
  const js = block('JS');
  assert.match(js, /'Hold'\) \+ ' <kbd>Activate<\/kbd> to revive ' \+ esc\(pr\.name\)/, 'the prompt names the downed player');
  assert.match(js, /if \(rv && rv\.state === 'holding'\)\{/, 'the centre ring runs only once the server said the hold started');
  // The body markers moved into the engine UI (nameplates.lua): no HTML marker layer, no bridge value.
  assert.doesNotMatch(html, /omw-dn-marks|downedMarks/, 'no HTML body markers left on the page');
  assert.match(js, /localStorage\.getItem\('omw\.reviveMode'\)/);
  assert.match(js, /cmd\('revive:' \+ m\)/);
  // the hooks outside the block are one call each
  assert.match(html, /Math\.round\(\(me\.yaw\|\|0\)\*20\), dnPartySig\(\)\]\); \/\/ OT3-294/);
  assert.match(html, /\+dnPartyTag\(r\)\+/);
  assert.match(html, /if \(dnIsDown\(r\)\) return; \/\/ OT3-294/);
  assert.match(html, /cp\.innerHTML = marks \+ dnCompassMarks\(me, myCell, rows\); \/\/ OT3-294/);
  assert.match(html, /dnSettingsRow\(sec\); \/\/ OT3-294/);
});

test('compass: a downed member in another EXTERIOR cell still has a direction', opts, () => {
  const m = /\/\*PARTYCOMPASS\*\/([\s\S]*?)\/\*END PARTYCOMPASS\*\//.exec(html)!;
  const js = block('JS');
  const fn = /function dnCompassMarks[\s\S]*?\n  \}\n/.exec(js)![0];
  const ext = /var DN_EXT = [^\n]+\n/.exec(js)![0];
  const others = [{ id: 7, name: 'Ann', cellKey: '3,4', x: 1000, y: 0, z: 0, bleedMs: 30000 }];
  const marks = new Function('esc', 'dnOther', 'dn', 'performance', `${m[1]}; ${ext}; ${fn}; return dnCompassMarks;`)(
    (x: string) => x, (id: number) => others.find((o) => o.id === id) ?? null, { seenAt: 0 }, { now: () => 0 },
  ) as (me: object, cell: string, rows: object[]) => string;
  const row = { playerId: 7, name: 'Ann', cell: '3,4' };
  assert.match(marks({ x: 0, y: 0, yaw: 0 }, '2,4', [row]), /class="mk dn".*Ann 14m/, 'another exterior cell: east of us');
  assert.equal(marks({ x: 0, y: 0, yaw: 0 }, 'balmora, guild of mages', [row]), '', 'we are inside elsewhere: frame only');
  assert.equal(marks({ x: 0, y: 0, yaw: 0 }, '2,4', [{ playerId: 8, name: 'Bo' }]), '', 'not downed: none');
});
