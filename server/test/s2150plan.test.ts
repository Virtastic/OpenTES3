// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2150 judges findings 445, 457, 589 and 910 from what it saw. Good facts pass; each fault put back in a small model, and each
// "it never happened", fails under its own finding. The script's line, the stump and the tomb are the retail ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's2150-two-friends-from-the-first-day.mjs');
const opts = { skip: !existsSync(FILE) };
type Rows = Record<string, { net?: number; dead?: boolean }>;
interface Plan {
  JUDGE: Record<string, (seen: any) => void>; CLAIMS: Record<string, string>; HEARD: string; HIDES: string; STUMP: string; STUMP_AT: { x: number; y: number }; TOMB: { cell: string };
  INVITE_MS: number; missing(first: Rows, followed: Rows, second: Rows): string[]; storedCount(docs: object[], item: string): number;
}
const plan = async () => await import(FILE) as Plan;

test('s2150: each finding passes on a good run and fails on its own fault', opts, async () => {
  const p = await plan();
  const good: Record<string, object> = {
    589: { creating: true, waitedMs: p.INVITE_MS + 30_000, told: true, joined: true },
    910: { had: true, hidden: true, stored: [1, 1, 1] },
    445: { first: 3, letGo: true, gone: [] },
    457: { walked: 890, apart: 5_600, off: 12 },
  };
  assert.deepEqual(Object.keys(good).sort(), Object.keys(p.CLAIMS).sort(), 'every claim is judged');
  for (const [n, seen] of Object.entries(good)) p.JUDGE[n]!(seen);
  const bad = (n: number, change: object, says: RegExp) => assert.throws(() => p.JUDGE[n]!({ ...good[n], ...change }), says, `${n} ${JSON.stringify(change)}`);
  bad(589, { told: false, joined: false }, /nothing on B's screen/);
  bad(589, { joined: false }, /the invite was gone/);
  bad(910, { stored: [1, 0, 0] }, /the server took A's/);
  bad(445, { gone: ['ancestor_ghost'] }, /nobody sees ancestor_ghost/);
  bad(457, { off: 890 }, /B sees A 890 u from where A stands/);
  bad(457, { off: null }, /does not see A/);
  // nothing was tested
  bad(589, { creating: false }, /nothing was tested/);
  bad(589, { waitedMs: p.INVITE_MS - 1 }, /nothing was tested/);
  bad(910, { had: false }, /nothing was tested/);
  bad(910, { hidden: false }, /nothing was tested/);
  bad(910, { stored: [] }, /the server took A's/);
  bad(445, { first: 0 }, /nothing was tested/);
  bad(445, { letGo: false }, /nothing was tested/);
  bad(457, { walked: 200 }, /nothing was tested/);
  bad(457, { walked: 6_792 }, /nothing was tested/);
  bad(457, { apart: 3_000 }, /nothing was tested/);
  bad(457, { apart: 9_000 }, /nothing was tested/);
});

test('s2150: who is missing from the tomb, and what the server holds', opts, async () => {
  const p = await plan();
  const first: Rows = { ghost: { net: 5 }, skeleton: { net: 6 }, bonewalker: { net: 7, dead: true }, 'a townsman': {} };
  assert.deepEqual(p.missing(first, {}, { ghost: { net: 5 }, skeleton: { net: 6 } }), []);
  assert.deepEqual(p.missing(first, {}, {}), ['ghost', 'skeleton'], 'the dead and the placed ones are not asked for');
  assert.deepEqual(p.missing(first, { ghost: { net: 5 } }, { skeleton: { net: 6 } }), [], 'one that came out with the player is not missing');
  assert.equal(p.storedCount([{ inventory: [{ id: 'Pick_Journeyman_01', n: 1 }, { id: 'gold_001', n: 9 }] }, {}], 'pick_journeyman_01'), 1);
});

test('s2150: B has read the invite only from the prompt or from a chat line that came after creation', opts, async () => {
  const p = await plan();
  const said = 'Ann invited you to their party (O)', lines = [{ textContent: said }];
  let tick = () => {};
  const window: Record<string, any> = {};
  vm.runInNewContext(p.HEARD, { window, document: { querySelectorAll: () => lines }, clearInterval: () => {}, setInterval: (f: () => void) => { tick = f; return 1; } });
  tick();
  assert.equal(window['__s2150'].length, 0, 'the line from before is not news');
  window['__omwPrompt'] = { text: 'Looking for a party? Press O to open Social.' };
  tick();
  assert.equal(window['__s2150'].length, 0);
  window['__omwPrompt'] = { text: 'Ann invited you to their party. Press O to answer.' };
  tick(); tick();
  assert.equal(window['__s2150'].length, 1);
  lines.push({ textContent: said });
  tick();
  assert.equal(window['__s2150'].length, 2);
});

test('s2150: the retail game has this stump, this line and creatures in this tomb', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), f = await morrowind();
  const stump = f.refs.filter((r) => r.id === p.STUMP);
  assert.equal(stump.length, 1);
  assert.ok(Math.hypot(stump[0]!.pos[0]! - p.STUMP_AT.x, stump[0]!.pos[1]! - p.STUMP_AT.y) < 50, 'A is sent to it');
  const script = [...f.scripts].find(([id]) => id.toLowerCase() === 'lookoutscript')?.[1] ?? '';
  assert.ok(script.toLowerCase().includes(`"${p.STUMP}"->${p.HIDES}`.toLowerCase()), 'lookoutScript hides the lockpick there');
  assert.ok(f.refs.filter((r) => r.cell.toLowerCase() === p.TOMB.cell.toLowerCase() && /^in_tomb_all_lev/.test(r.id)).length >= 3);
});
