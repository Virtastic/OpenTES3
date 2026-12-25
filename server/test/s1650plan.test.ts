// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-438: s1650's shape, and Huleeya's quest as Morrowind.esm holds it: the three racists carry
// racistSafe (calm at 15), "travel together" choice 1 writes 18 with AiFollowCell to Jobasha's (and
// below 15 StartCombat on the three), HuleeyaFollow writes 20 in Jobasha's, and every actor named
// stands where the scenario expects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1650-huleeya-racists-and-escort.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MWDATA = process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata');
const ESM = join(MWDATA, 'Morrowind.esm');
type Mod = { CELL: string; JOBASHA: string; HULEEYA: string; KILLED: string; TALKED: string; OTHERS: string[]; QUEST: string; ANCHOR_HERE: string;
  claimsBy: (l: object[], n: string, from?: number) => object[] };

test('s1650: one scenario of that id; stage 2, persuade, the fight branch and the kill, both travel, Jobasha\'s, relog', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1650-/.test(f)), ['s1650-huleeya-racists-and-escort.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  const run = s.slice(s.indexOf('export default async function run'));
  const at = (x: string) => run.indexOf(x);
  const order = [at("topic: 'troublesome fools'"), at('ensureDisposition(ctx, b, TALKED'), at('converse(ctx, a, HULEEYA'), at('killUntil(ctx, a, n'), at('converse(ctx, b, HULEEYA'), at('jump(ctx, c'), at('relogBoth(')];
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1]!)), `out of order: ${order}`);
});

test('s1650: claimsBy reads worldstate.ts\'s actor.follow_claim after the mark', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as Mod;
  const lines = [{ from: 'b', follow: 'x' }, { from: 'b', follow: 'x' }, { from: 'b', follow: null }, { from: 'a', follow: 'x' }];
  assert.equal(m.claimsBy(lines, 'b', 1).length, 1);
  srcMatch(readFileSync(join(ROOT, 'server', 'src', 'core', 'worldstate.ts'), 'utf8'), /'actor\.follow_claim', \{ from: player\.name,/);
});

test('s1650: Huleeya, the racists and their scripts as Morrowind.esm holds them', { skip: existsSync(ESM) && !skip ? false : 'no retail Morrowind.esm' }, async () => {
  const { readRecords, sub, zstr } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'esm-reader.mjs')).href) as {
    readRecords: (p: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; sub: (r: object, n: string) => Buffer | undefined; zstr: (b?: Buffer) => string };
  const m = await import(pathToFileURL(FILE).href) as Mod;
  const scripts = new Map<string, string>(), npcScript = new Map<string, string>(), placed = new Map<string, Set<string>>();
  const results: { dial: string; spk: string; text: string }[] = [], stages = new Set<number>();
  let dial = '';
  for (const r of readRecords(ESM)) {
    if (r.type === 'SCPT') scripts.set(zstr(sub(r, 'SCHD')?.subarray(0, 32)).toLowerCase(), sub(r, 'SCTX')?.toString('latin1') ?? '');
    else if (r.type === 'NPC_') npcScript.set(zstr(sub(r, 'NAME')).toLowerCase(), zstr(sub(r, 'SCRI')).toLowerCase());
    else if (r.type === 'CELL') {
      const name = zstr(sub(r, 'NAME'));
      if (name === m.CELL || name === m.JOBASHA) placed.set(name, new Set(r.subs.filter(([k]) => k === 'NAME').map(([, v]) => zstr(v).toLowerCase())));
    } else if (r.type === 'DIAL') dial = zstr(sub(r, 'NAME')).toLowerCase();
    else if (r.type === 'INFO') {
      if (dial === m.QUEST) stages.add(sub(r, 'DATA')!.readInt32LE(4));
      results.push({ dial, spk: zstr(sub(r, 'ONAM')).toLowerCase(), text: zstr(sub(r, 'BNAM')) });
    }
  }
  for (const n of [m.KILLED, ...m.OTHERS]) {
    assert.equal(npcScript.get(n), 'racistsafe', `${n}'s script`);
    assert.ok(placed.get(m.CELL)?.has(n), `${n} placed in ${m.CELL}`);
  }
  assert.ok(placed.get(m.CELL)?.has(m.HULEEYA) && placed.get(m.CELL)?.has(m.ANCHOR_HERE), 'Huleeya and the anchor in the Cornerclub');
  assert.ok(placed.get(m.JOBASHA)?.has('jobasha'), 'Jobasha in his shop');
  srcMatch(scripts.get('racistsafe')!, /GetJournalIndex A1_7HuleeyaInformant == 15[\s\S]*StopCombat[\s\S]*SetFight 10/);
  srcMatch(scripts.get(npcScript.get(m.HULEEYA)!)!, /GetPCCell "Vivec, Jobasha's Rare Books" == 1[\s\S]*Journal, "A1_7HuleeyaInformant", 20/);
  const travel = results.filter((x) => x.dial === 'travel together' && x.spk === m.HULEEYA && /AiFollowCell/.test(x.text));
  assert.equal(travel.length, 2, 'two "travel together" answers (calm and fight)');
  assert.ok(travel.every((x) => /Journal, "A1_7HuleeyaInformant", 18/.test(x.text)));
  assert.ok(travel.some((x) => /"Urven Davor"->StartCombat Player/.test(x.text)), 'the fight branch');
  assert.ok(results.some((x) => x.dial === 'troublesome fools' && x.spk === m.HULEEYA && /Journal A1_7HuleeyaInformant 2/.test(x.text)));
  assert.ok(results.some((x) => x.spk === m.TALKED && /Journal, "A1_7HuleeyaInformant", 15/.test(x.text)));
  for (const s of [2, 15, 18, 20]) assert.ok(stages.has(s), `stage ${s}`);
});
