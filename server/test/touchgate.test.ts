// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-159: the engine page refuses a touch-only device with a clear message (the game has no
// touch controls), instead of downloading the whole game to a canvas nothing can steer.
// Scope resolution for the page is pagescope.test.ts's job; this executes the predicate.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

function gate(): string {
  const all = [...html.matchAll(/OT3-159 TOUCH-ONLY GATE: BEGIN([\s\S]*?)OT3-159 TOUCH-ONLY GATE: END/g)];
  assert.equal(all.length, 1, 'exactly one gate block');
  return all[0]![1]!;
}

type Mq = ((q: string) => boolean) | null;
function predicate(): (mq: Mq, touchPoints: number) => boolean {
  const m = /\/\*TOUCHONLY\*\/([\s\S]*?)\/\*END TOUCHONLY\*\//.exec(gate());
  assert.ok(m, 'predicate block present');
  return new Function(`${m[1]}; return omwTouchOnly;`)() as (mq: Mq, touchPoints: number) => boolean;
}
const device = (fine: boolean, coarse: boolean): Mq => (q) => (q === '(any-pointer: fine)' ? fine : q === '(any-pointer: coarse)' ? coarse : false);

test('touch-only gate: phones and tablets without a mouse are refused, anything with a mouse is not', opts, () => {
  const touchOnly = predicate();
  assert.equal(touchOnly(device(false, true), 5), true, 'phone / tablet');
  assert.equal(touchOnly(device(false, false), 5), true, 'touch points but no pointer media support reported');
  assert.equal(touchOnly(device(true, true), 10), false, 'touchscreen laptop, or a tablet with a mouse attached');
  assert.equal(touchOnly(device(true, false), 0), false, 'desktop');
  assert.equal(touchOnly(device(false, false), 0), false, 'nothing reported: never refuse on a guess');
  assert.equal(touchOnly(null, 5), false, 'no matchMedia at all');
});

test('touch-only gate: runs before the engine loads, says why and offers a way back, has an escape hatch', opts, () => {
  const g = gate();
  srcMatch(g, /omwPreflightFail\('touch-only', 'This needs a keyboard and mouse'/);
  // OT3-321 (3b3888a5): the copy says why (built for keyboard and mouse) and points a tablet at the
  // ?touchok touch prototype instead of saying there are no touch controls at all.
  srcMatch(g, /built for a keyboard and mouse/);
  srcMatch(g, /on-screen touch prototype[\s\S]*\?touchok to the address/);
  srcMatch(g, /actionHref: '\/'/);
  srcMatch(g, /\[\?&\]touchok\\b/, '?touchok skips it');
  assert.ok(html.indexOf('OT3-159 TOUCH-ONLY GATE: BEGIN') < html.indexOf("__ENGINE_DIR + 'openmw.js'"), 'before the engine script is injected');
  assert.ok(html.indexOf("address: 'i64'") < html.indexOf('OT3-159 TOUCH-ONLY GATE: BEGIN'), 'after the browser gates');
});
