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
  for (const id of ['omw-downed', 'omw-dn-bleed', 'omw-dn-hold', 'omw-dn-who', 'omw-dn-why', 'omw-dn-giveup', 'omw-dn-help', 'omw-protect', 'omw-dn-live']) {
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
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\{\s*#omw-downed, #omw-downed \*, #omw-protect\{ animation:none !important; transition:none !important; \}/);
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
