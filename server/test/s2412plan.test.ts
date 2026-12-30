// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2412 (things on a dying line) without a browser: its parts, its judges, the word that kills the line, and that its things lie where it looks for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

interface Opening { sent: number; asked: number; late: boolean; other?: string | null; ringOnPage: boolean }
interface Scen {
  NEEDS: object; EXTRA: number[]; OTHER_WORDS: string[]; FOUR: string[]; WORDS: string[]; WAITED_MS: number;
  judgeOpening(o: Opening): { skip?: string; fault?: string }; dieAfterWord(w: unknown, id: string, words: string[]): number; noteSent(w: unknown, name: string): number;
  PURSE: { had: number; given: number; laid: number }; unheardPile(f: object): string | null; judgePurse(c: object): string | null;
}
const file = scenarioFile('s2412'), skip = skipWithout(file);
/** An event frame: u16 type, u32 seq, u8 length, name, and something of a body. */
const frame = (name: string, body = ''): Uint8Array => Uint8Array.from([2, 0, 1, 0, 0, 0, name.length, ...Array.from(name + body, (c) => c.charCodeAt(0))]);
function page(): { w: Record<string, unknown>; out: string[]; Sock: new () => { send(d: unknown): void; onmessage?: () => void } } {
  const out: string[] = [];
  class Sock { onmessage?: () => void; send(d: unknown): void { const u = d as Uint8Array; out.push(String.fromCharCode(...u.slice(7, 7 + u[6]!))); } }
  return { w: { WebSocket: Sock }, out, Sock };
}

test('s2412: its parts, all played in every sweep', { skip }, async () => {
  const m = await checkParts('s2412') as unknown as Scen;
  assert.deepEqual([m.EXTRA, m.NEEDS], [[], {}]);
  assert.equal(m.FOUR.length, 4);
});

test('s2412: an opening is only judged when it had to wait for the simulator', { skip }, async () => {
  const { judgeOpening, WAITED_MS } = await scenarioExports(file!) as unknown as Scen, good = { sent: 1_000, asked: 1_000 + WAITED_MS + 50, late: false, ringOnPage: true };
  assert.deepEqual(judgeOpening(good), {});
  for (const x of [{ sent: 0 }, { asked: 1_020 }, { asked: 0, late: true }, { late: true }, { asked: 0, other: 'world.container_seed_refused' }]) assert.ok(judgeOpening({ ...good, ...x }).skip, JSON.stringify(x));
  for (const x of [{ asked: 0 }, { ringOnPage: false }]) assert.ok(judgeOpening({ ...good, ...x }).fault, JSON.stringify(x));
});

test('s2412: the line dies after the first word about the thing, and the next socket lives', { skip }, async () => {
  const { dieAfterWord, WORDS } = await scenarioExports(file!) as unknown as Scen, { w, out, Sock } = page(), s = new Sock();
  s.onmessage = () => { throw new Error('heard'); };
  dieAfterWord(w, 'iron club', WORDS);
  s.send(frame('PlayerInventory', 'iron longsword'));
  s.send(frame('PlayerPosition', 'iron club'));
  assert.equal(w['__s2412word'], '');
  s.send(frame('PlayerItemAcquired', 'Iron Club'));
  s.send(frame('ContainerOpRequest', 'iron club'));
  s.onmessage();
  assert.equal(w['__s2412word'], 'PlayerItemAcquired');
  const next = new Sock();
  next.send(frame('ContainerOpRequest', 'iron club'));
  assert.deepEqual(out, ['PlayerInventory', 'PlayerPosition', 'PlayerItemAcquired', 'ContainerOpRequest']);
  dieAfterWord(w, 'iron longsword', WORDS); // the next thing, over the first
  next.send(frame('ContainerOpRequest', 'iron longsword'));
  next.send(frame('ContainerOpRequest', 'iron longsword'));
  assert.equal(out.length, 5);
});

test('s2412: the names of the frames and of the log lines are those of the code', { skip }, async () => {
  const text = readFileSync(file!, 'utf8'), ws = readFileSync(join(process.cwd(), 'src/core/worldstate.ts'), 'utf8');
  const { OTHER_WORDS } = await scenarioExports(file!) as unknown as Scen;
  for (const e of ['world.container_seed_ask', 'world.container_seed_timeout', ...OTHER_WORDS]) { srcMatch(text, new RegExp(e.replace('.', '\\.'))); srcMatch(ws, new RegExp(`'${e.replace('.', '\\.')}'`)); }
  const all = ws + readFileSync(join(process.cwd(), 'src/core/playerstate.ts'), 'utf8');
  for (const n of ['ContainerOpRequest', 'PlayerItemAcquired', 'PlayerInventory', 'ContainerOpen']) srcMatch(all, new RegExp(`\\b${n}\\b`));
});

test('s2412: the four things lie in the basket on the retail files', { skip: skip || (MW ? false : 'no retail data') }, async () => {
  const { FOUR } = await scenarioExports(file!) as unknown as Scen, { items } = await retail();
  const { BASKET } = await scenarioExports(scenarioFile('s2022')!) as unknown as { BASKET: string }, basket = items.get(BASKET)!.items;
  assert.equal(new Set(FOUR).size, 4);
  for (const id of FOUR) assert.equal(basket.filter((x) => x === id).length, 1, id);
});

test('s2412: money laid down unheard: when the moment was hit, and where the money has to be', { skip }, async () => {
  const { PURSE, unheardPile, judgePurse } = await scenarioExports(file!) as unknown as Scen, at = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString();
  assert.ok(PURSE.laid >= 5 && PURSE.had - PURSE.given - PURSE.laid > 0, 'the engine has its own name for a pile of five or more, and something stays in the purse');
  const hit = { done: { ts: at(5) }, closed: { ts: at(9) }, had: 100, phase: 'open', left: 50, waiting: 1 };
  assert.equal(unheardPile(hit), null);
  for (const miss of [{ done: undefined }, { closed: undefined }, { closed: { ts: at(4) } }, { had: 70 }, { phase: 'end' }, { left: 100 }, { waiting: 0 }, { waiting: NaN }, { gap: { name: 'x' } }]) assert.ok(unheardPile({ ...hit, ...miss }), JSON.stringify(miss));
  const both = (n: number) => ({ record: n, page: n }), right = { a: both(20), b: both(30), floor: { record: 50, page: 1 } };
  assert.equal(judgePurse(right), null);
  assert.match(judgePurse({ ...right, a: { record: 20, page: 70 } })!, /; the pages: 70 with the giver, 30 with the other, 1 pile/, 'the release without the mend, before the pack is told again');
  for (const bad of [{ a: both(70) }, { a: both(50), b: both(0) }, { floor: both(0) }, { floor: { record: 50, page: 2 } }, { floor: { record: 100, page: 1 } }]) assert.ok(judgePurse({ ...right, ...bad }), JSON.stringify(bad));
});
