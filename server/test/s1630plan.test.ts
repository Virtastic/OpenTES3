// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 210): s1630 proves an escort copy follows the character after a relog and a
// party member while its leader is away, and is the leader's again (finding 741). This pins its shape without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, morrowind } from './esmfacts';
import { retail } from './sideplan';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1630-escort-rebinds-after-relog.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';

test('s1630: one scenario of that id; party, escort, logout, return, the friend leaves, in order; JOURNEY.md row', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1630-/.test(f)), ['s1630-escort-rebinds-after-relog.mjs']);
  const s = readFileSync(FILE, 'utf8');
  // B walks on while A is AWAY: once A is back the copy is A's again (escort.ts rebindFollow), and stands still for B.
  const order = ['social:PartyAccept', 'escort:${rec}', "'phase.escort'", 'a.close()', 'rebound(t1, bId', 'leads(ctx, b,', 'joinFresh(', 'rebound(t2, aId', 'b.close()', 'leads(ctx, a,'].map((k) => s.indexOf(k));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1]!)), `the beats run in order: ${order.join(', ')}`);
  srcMatch(s, /phase\.escort_rebound/);
  // Finding 1186 comes last: B back, out of the party, indoors for longer than PARTED_MS, and home again.
  const last = ["joinFresh(ctx, 'sc-b'", 'social:PartyLeave', 'PositionCell', 'ctx.sleep(14_000)', 'Player->Position ', 'dist2(seen, his) >= 400, `B'].map((k) => s.indexOf(k));
  assert.ok(last.every((x, i) => x > (i === 0 ? order.at(-1)! : last[i - 1]!)), `the last beat runs in order: ${last.join(', ')}`);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1630 \| s1630-escort-rebinds-after-relog\.mjs \|/m, 'JOURNEY.md has the s1630 row');
});

// Finding 1929: both hold a quest that names him (else B is a guest, and the walk is not theirs), and he has road enough for two stretches of 480 u and a third.
test('s1630: the quests of the last walk are real, and both townsmen live far enough from its end', { skip: skip || !MW }, async () => {
  const m = await import(FILE) as { QUEST_OF: Record<string, [string, number]>; timeoutMs: number };
  const s = readFileSync(FILE, 'utf8'), f = await morrowind(), { db } = await retail();
  const [x, y] = /const DEST = \{ x: (-?\d+), y: (-?\d+)/.exec(s)!.slice(1).map(Number) as [number, number];
  assert.deepEqual(Object.keys(m.QUEST_OF).sort(), ['fargoth', 'vodunius nuccius']);
  for (const [who, [quest, stage]] of Object.entries(m.QUEST_OF)) {
    const home = f.refs.filter((r) => r.id === who);
    assert.equal(home.length, 1);
    assert.equal(home[0]!.cell, '-2,-9');
    assert.ok(Math.hypot(home[0]!.pos[0]! - x, home[0]!.pos[1]! - y) > 1_300, `${who}: ${Math.hypot(home[0]!.pos[0]! - x, home[0]!.pos[1]! - y)}`);
    assert.ok([...db.dials.get(quest)!.infos.values()].some((i) => i.conds.length === 0 && i.text !== '') && stage > 0, quest);
    srcMatch([...db.dials.values()].flatMap((d) => [...d.infos.values()]).map((i) => i.result).join('\n'), new RegExp(`Journal "?${quest}"? ${stage}\\b`, 'i'));
  }
  // The leader is back first: the other order passes in his own cell without the fix.
  const order = ['const him = ', 'stageByHook(ctx, c, quest', 'partyUp(ctx, a', 'escort:${him}', 'b.close()', 'a.close()', "joinFresh(ctx, 'sc-a'", "joinFresh(ctx, 'sc-b'", "'phase.escort_rejoined'", "a.close()", "'phase.escort_rebound'", 'leads(ctx, b, him'];
  let at = s.indexOf('// Beat 5');
  for (const k of order) { const next = s.indexOf(k, at + 1); assert.ok(next > at, k); at = next; }
  assert.ok(m.timeoutMs <= 25 * 60_000);
});
