// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3768 (finding 2807, s170 on update 1): the server answered one death twice, 0.3 s apart. The scenario snapped at the first
// health above 0, the second answer put the body back, and the snap was never repeated. The two helpers of _probe.mjs, on a
// made-up page with a made-up clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const DIR = join(fileURLToPath(new URL('.', import.meta.url)), '../../wasm-build/mp-scenarios');
const skip = existsSync(DIR) ? false : 'no scenarios here';
type Pose = { x: number; y: number; z: number };
const SEA: Pose = { x: -20_000, y: -72_000, z: 0 }, SPOT: Pose = { x: -12_500, y: -53_100, z: 880 };

/** A page whose pose is `at(ms, snaps)`; time passes only by sleeping and waiting. */
function page(at: (ms: number, snaps: number[]) => Pose) {
  let now = 0; const snaps: number[] = [], said: string[] = [];
  const real = Date.now;
  const run = (expr: string) => new Function('window', `return ${expr}`)({ omw: { state: { pose: JSON.stringify(at(now, snaps)) } } });
  const c = {
    name: 'friend', cmd: async (s: string) => { if (s.startsWith('snapto:')) snaps.push(now); }, eval: async (e: string) => run(e),
    waitFor: async (e: string, ms: number) => { for (const by = now + ms; now < by; now += 250) if (run(e)) return; throw new Error('timeout'); },
  };
  const ctx = { log: (s: string) => said.push(s), sleep: async (ms: number) => { now += ms; } };
  const clocked = async <T>(f: () => Promise<T>): Promise<T> => { Date.now = () => now; try { return await f(); } finally { Date.now = real; } };
  return { c, ctx, snaps, said, clocked, now: () => now };
}
const probe = async () => await import(join(DIR, '_probe.mjs')) as any;

test('nobody moves before the second answer is in', { skip }, async () => {
  const { settledAfterRespawn } = await probe();
  const p = page((ms) => (ms < 1_000 ? SEA : { ...SEA, x: SEA.x + 900 }));
  assert.equal(await p.clocked(() => settledAfterRespawn(p.ctx, p.c)), true);
  assert.ok(p.now() >= 3_000 && p.now() < 5_000, `went on at ${p.now()} ms`);
  const never = page((ms) => ({ ...SEA, x: SEA.x + ms }));
  assert.equal(await never.clocked(() => settledAfterRespawn(never.ctx, never.c)), false);
  assert.match(never.said.join(), /not still/);
});

test('after a respawn a snap that is undone is made again and said; three at most', { skip }, async () => {
  const { snapAcross } = await probe();
  const good = page((_ms, s) => (s.length ? SPOT : SEA));
  assert.equal(await good.clocked(() => snapAcross(good.ctx, good.c, SPOT, 'hop 1')), 1);
  assert.equal(good.said.length, 0);
  const undone = page((ms, s) => (s.length > 1 || (s.length === 1 && ms < s[0]! + 400) ? SPOT : SEA)); // the second answer, 0.4 s after the snap
  assert.equal(await undone.clocked(() => snapAcross(undone.ctx, undone.c, SPOT, 'hop 1', { tries: 3 })), 2);
  assert.match(undone.said.join(), /snap 1 of 3 landed, and the body was put back/);
  const refused = page(() => SEA);
  assert.equal(await refused.clocked(() => snapAcross(refused.ctx, refused.c, SPOT, 'hop 1', { tries: 3 })), 0);
  assert.equal(refused.snaps.length, 3);
  assert.equal(refused.said.length, 3);
});

test('who moves right after standing up waits first', { skip }, () => {
  const src = (f: string) => readFileSync(join(DIR, f), 'utf8');
  assert.match(src('s170-fresh-install.mjs'), /downed window\)'\);\n +await settledAfterRespawn\(ctx, guest, [^\n]+\n +ctx\.log[^\n]+\n +\{ const \[sx/);
  assert.match(src('s170-fresh-install.mjs'), /if \(tries > 1\) await snapAcross\([^\n]+\n +else await c\.cmd\([^\n]+\n +await avatarRules\(ctx, c, 60_000/, 'and the old check still judges');
  assert.equal(src('s170-fresh-install.mjs').match(/tries: \d/g)?.length, 1, 'only the hop out of the water is repeated: a move undone anywhere else is a fault');
  assert.match(src('s2107-song-steam-and-akulakhans-crank.mjs'), /await settledAfterRespawn\(ctx, a\);/);
  assert.match(src('s631-repeat-death-weakened.mjs'), /return sent\[before\];/, 'the second answer to the first death is not the second death');
});
