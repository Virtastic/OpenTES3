// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-915: s712 must not stand a character on the Manor District spot where the sim peer's avatar
// falls through the floor. On 871d1e5d, A was sent back out to (1686,-481), HIDEOUT + 150. Its
// avatar dropped to z -965/-988 under the water there and drowned over 3.5 min while A stood dry
// at z 780, so A "died before the relog". B's avatar had fallen at the same spot in step 1, and
// 2771453d's FLAKY (OT3-892/895) happened there too (the peer's floor there is OT3-916). Both
// characters are also kept full from the first second to the relog.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCEN = fileURLToPath(new URL('../../wasm-build/mp-scenarios', import.meta.url));
const S712 = join(SCEN, 's712-tribunal-db-hideout-dandras.mjs');
const skip = existsSync(S712) ? false : 'wasm-build/ is not in this build context';

const HIDEOUT = { x: 1536, y: -281 };
const HOLE = { x: 1686, y: -481 }; // where both avatars fell on 871d1e5d (and A on 2771453d)
const DRY = [{ x: 1536, y: -481 }, { x: 1836, y: -481 }]; // where both stayed dry in that run

test('OT3-915: s712 stands A and B only on the spots that stayed dry, in reach of the activator', { skip }, async () => {
  const m = await import(pathToFileURL(S712).href);
  assert.ok(m.STAND && typeof m.STAND.a === 'number' && typeof m.STAND.b === 'number', 's712 exports its stand offsets (STAND)');
  for (const who of ['a', 'b'] as const) {
    const at = { x: HIDEOUT.x + m.STAND[who], y: HIDEOUT.y - 200 };
    assert.ok(Math.hypot(at.x - HOLE.x, at.y - HOLE.y) >= 100, `${who} stands at (${at.x},${at.y}), on the peer's hole`);
    assert.ok(DRY.some((d) => d.x === at.x && d.y === at.y), `${who} stands at (${at.x},${at.y}), not on a spot proven dry`);
    // dbHideoutScript: GetDistance Player <= 512.
    assert.ok(Math.hypot(at.x - HIDEOUT.x, at.y - (HIDEOUT.y)) < 512, `${who} stands out of the activator's 512 u`);
  }
  assert.notEqual(m.STAND.a, m.STAND.b, 'A and B do not stand on each other');
});

test('OT3-915: no literal +150 Manor District spot is left in s712, and every stand goes through STAND', { skip }, () => {
  const src = readFileSync(S712, 'utf8');
  srcNoMatch(src, /walkUpToHideout\(ctx, [ab], \d+\)/, 'walkUpToHideout takes STAND, not a literal offset');
  srcNoMatch(src, /x: HIDEOUT\.at\.x \+ \d+, y: HIDEOUT\.at\.y - 200/, 'the walk back out uses STAND, not a literal offset');
  assert.equal((src.match(/walkUpToHideout\(ctx, [ab], STAND\.[ab]\)/g) ?? []).length, 3);
  assert.equal((src.match(/x: HIDEOUT\.at\.x \+ STAND\.[ab], y: HIDEOUT\.at\.y - 200/g) ?? []).length, 2);
});

test('OT3-915: s712 keeps both characters full from before the toughen until the relog', { skip }, () => {
  const src = readFileSync(S712, 'utf8');
  const runAt = src.indexOf('export default async function run');
  const body = src.slice(runAt);
  const keepAt = body.indexOf('[keepFull(ctx, a), keepFull(ctx, b)]');
  const toughenAt = body.indexOf('toughen(ctx, a, 5)');
  const stopAt = body.indexOf('keepAlive.map((stop) => stop())');
  const relogAt = body.indexOf('relogBoth(');
  assert.ok(keepAt > 0, 'both are kept full (keepFull for a and b)');
  assert.ok(keepAt < toughenAt, 'the keep-alive starts before the toughen ladder');
  assert.ok(stopAt > toughenAt && stopAt < relogAt, 'the keep-alive stops (in a finally) before the relog');
  srcMatch(body.slice(stopAt - 200, stopAt), /finally \{/, 'stopped in a finally');
  // Before toughen sets the target, refill reads the live maximum.
  srcMatch(src, /maxHp\[c\.name\] \?\? \(await barsOf\(c\)/);
  // What s712 asserts is unchanged.
  for (const s of ["before the relog", "his forced greeting (INFO 2736297202775214789)", "the bystander's greeting ran", 'stored ${HUNT}']) {
    assert.ok(src.includes(s), `s712 still checks: ${s}`);
  }
});
