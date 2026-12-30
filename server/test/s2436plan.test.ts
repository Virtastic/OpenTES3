// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2436 (OT3-2849, finding 1535) without a browser: the loop that holds the page, its judge, that the standstill is longer than both waits of the page and shorter than the
// server's patience, and what the game's script counts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { MW, ROOT, code, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

type Vars = { timer: number; initialized: number };
interface Scen {
  HANG_MS: number; REPORT: { quest: string; script: string; begun: number }; hangScript(ms: number): string;
  judgeHang(x: { hang: { n: number; ms?: number; gate?: string } | null; dropped: boolean; old: Vars; now?: Vars; gate: string }): { wrong?: string | null; unjudged?: string };
}
const file = scenarioFile('s2436'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp'), load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2436: the page stands still once, inside the line that says the scripts were started', { skip: gone }, async () => {
  await checkParts('s2436');
  const { hangScript } = await load(), said: string[] = [], console = { log: (t: string) => { said.push(t); } }; let t = 0;
  const window = { omw: { state: { restoreGate: 'closed' } } } as { omw: object; __s2436?: { n: number; ms?: number; gate?: string } };
  vm.runInNewContext(hangScript(50), { window, console, performance: { now: () => (t += 10) } });
  console.log('[mp] something else');
  assert.equal(window.__s2436!.n, 0);
  console.log('L [mp] started 3 campaign global scripts');
  assert.ok((window.__s2436!.n as number) === 1 && window.__s2436!.ms! >= 50 && window.__s2436!.gate === 'closed');
  const before = t;
  console.log('[mp] started 3 campaign global scripts');
  assert.equal(t, before, 'not a second time');
  assert.equal(said.length, 3, 'every line is still written');
});

test('s2436: what is right, what is not, and what says nothing', { skip: gone }, async () => {
  const { judgeHang: j } = await load(), hang = { n: 1, ms: 36_000, gate: 'closed' }, old = { timer: 70, initialized: 1 }, ok = { hang, dropped: false, old, now: { timer: 75, initialized: 1 }, gate: 'open:restored' };
  assert.equal(j(ok).wrong, null);
  assert.match(j({ ...ok, now: { timer: 3, initialized: 1 } }).wrong!, /began again/, 'without the mend');
  assert.match(j({ ...ok, now: { timer: 0, initialized: 0 } }).wrong!, /began again/);
  assert.match(j({ ...ok, gate: 'open:timeout' }).wrong!, /before the character was back/, 'without the mend');
  for (const x of [{ hang: null }, { hang: { n: 0 } }, { hang: { ...hang, ms: 20_000 } }, { hang: { ...hang, gate: 'open:restored' } }, { dropped: true }, { now: undefined }, { now: { timer: 601, initialized: 2 } }]) assert.ok(j({ ...ok, ...x }).unjudged, JSON.stringify(x));
});

test('s2436: the standstill is longer than both waits of the page and shorter than the patience of the server', { skip: gone || (existsSync(LUA) ? false : 'openmw/ is not in this build context') }, async () => {
  const { HANG_MS } = await load(), num = (f: string, re: RegExp) => Number(re.exec(readFileSync(f, 'utf8'))?.[1]);
  assert.ok(HANG_MS > 1000 * num(join(LUA, 'quests.lua'), /pendingVarsUntil = core\.getRealTime\(\) \+ (\d+)/));
  assert.ok(HANG_MS > 1000 * num(join(LUA, 'restoregate.lua'), /gate\.TIMEOUT_S = (\d+)/));
  assert.ok(HANG_MS + 10_000 < 2 * num(join(process.cwd(), 'src', 'net', 'ws.ts'), /PONG_DEADLINE_MS = (\d+)_000 \* 2/) * 1000);
  assert.ok(readFileSync(join(LUA, 'quests.lua'), 'utf8').includes("print('[mp] started ' .. tostring(n) .. ' campaign global scripts')"), 'the line it waits for');
});

test("s2436: the report's script counts seconds and ends by itself only after ten minutes", { skip }, async () => {
  const { db } = await retail(), { REPORT: r } = await load(), t = code([...db.scripts].find(([k]) => k.toLowerCase() === r.script)![1]).replace(/\s+/g, ' ');
  assert.match(t, /set timer to \( timer \+ GetSecondsPassed \)/i);
  assert.match(t, /timer >= 600/);
  assert.match(t, /set initialized to 2/i, 'its end, which is no fault');
  assert.match(t, /GetJournalIndex "CO_9" >= 10 \).*set initialized to 1/i);
  assert.ok(r.begun < 300);
});
