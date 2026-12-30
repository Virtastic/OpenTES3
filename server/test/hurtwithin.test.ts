// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// _parts.mjs hurtWithin: "was struck" and "is left alone" of s1872, s2365, s2369, s2370, s2374, s2381, s2394 and s2426. Bare hands take fatigue and no health (s2418): with health alone the first
// is said wrongly and the second passes wrongly. And who strikes there, with what, on the retail masters (skipped without them).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIR, MW } from './sideplan';

const FILE = join(DIR, '_parts.mjs'), skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
type Parts = { hurtWithin: (ctx: unknown, c: unknown, ms: number) => Promise<string | null>; harm: (c: unknown) => () => Promise<string | null | undefined>; Unjudged: new () => Error };
const parts = async (): Promise<Parts> => await import(FILE) as Parts;
/** A page whose bars are these, one after the other; the last stays. */
const page = (...bars: [string, string][]) => { let i = 0; return { name: 'A', eval: async () => JSON.stringify(bars[Math.min(i++, bars.length - 1)]) }; };
const ctx = { sleep: () => new Promise((r) => setTimeout(r, 1)) };
const lost = async (...bars: [string, string][]): Promise<string | null> => (await parts()).hurtWithin(ctx, page(...bars), 60);

test('health or fatigue: either is a blow', { skip }, async () => {
  assert.equal(await lost(['100/100', '200/200'], ['92/100', '200/200']), '100 -> 92');
  assert.equal(await lost(['100/100', '200/200'], ['100/100', '188/200']), 'fatigue 200 -> 188', 'bare hands');
  assert.equal(await lost(['100/100', '200/200'], ['100/100', '198/200'], ['100/100', '196/200']), 'fatigue 200 -> 196', 'small ones add up');
  assert.equal(await lost(['100/100', '200/200'], ['0/100', '200/200']), '100 -> 0', 'a death');
});
test('nothing of this is a blow', { skip }, async () => {
  assert.equal(await lost(['100/100', '200/200']), null);
  assert.equal(await lost(['40/100', '90/200'], ['70/100', '120/200'], ['100/100', '200/200']), null, 'a fill, and fatigue that comes back');
  assert.equal(await lost(['100/100', '400/400'], ['100/100', '200/200'], ['100/100', '200/200']), null, 'other attributes, another largest value');
  assert.equal(await lost(['100/100', '200/200'], ['98/100', '198/200']), null);
  assert.equal(await lost(['100/100', ''], ['100/100', '150/200'], ['100/100', '155/200']), null, 'the fatigue is told later than the health');
  assert.equal(await lost(['', ''], ['100/100', '200/200']), null);
});
test('after another largest value a blow is seen again; without a word about the health nothing is judged', { skip }, async () => {
  assert.equal(await lost(['100/100', '400/400'], ['100/100', '200/200'], ['100/100', '190/200']), 'fatigue 200 -> 190');
  const { Unjudged } = await parts();
  await assert.rejects(lost(['', '']), Unjudged);
});
test('health only: less fatigue after a restart of the simulator is no blow', { skip }, async () => {
  const p = await parts() as unknown as { hurtWithin: (ctx: unknown, c: unknown, ms: number, how: { healthOnly: boolean }) => Promise<string | null> };
  assert.equal(await p.hurtWithin(ctx, page(['100/100', '200/200'], ['100/100', '90/200']), 60, { healthOnly: true }), null);
  assert.equal(await p.hurtWithin(ctx, page(['100/100', '200/200'], ['80/100', '90/200']), 60, { healthOnly: true }), '100 -> 80');
});
test('nobody keeps a copy of it that sees health alone', { skip }, () => {
  const own = readdirSync(DIR).filter((f) => /^s\d+-.*\.mjs$/.test(f) && /function hurtWithin\(/.test(readFileSync(join(DIR, f), 'utf8')));
  assert.deepEqual(own, []);
});

/** Who strikes, or must not, where hurtWithin watches, and in s2158 (Karrod), whose own look sees health alone. */
const ARMED = ['karrod', 'carnius magius', 'tanisie verethi', 'hrisskar flat-foot', 'db_assassin1', 'brerama selas', 'temis romavel', 'anise romoran'];
test('retail: who strikes there has a weapon, and Foryn Gilnith of s2418 has none', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; sub: (r: unknown, t: string) => Buffer | undefined; zstr: (b: Buffer) => string };
  const kind = new Map<string, number>(), lists = new Map<string, string[]>(), packs = new Map<string, string[]>();
  for (const f of defaultContentList(MW!)) for (const r of readRecords(f)) {
    if (!['WEAP', 'LEVI', 'NPC_'].includes(r.type)) continue;
    const id = zstr(sub(r, 'NAME')!).toLowerCase();
    if (r.type === 'WEAP') kind.set(id, sub(r, 'WPDT')!.readUInt16LE(8));
    if (r.type === 'LEVI') lists.set(id, r.subs.filter(([k]) => k === 'INAM').map(([, v]) => zstr(v).toLowerCase()));
    if (r.type === 'NPC_') packs.set(id, r.subs.filter(([k]) => k === 'NPCO').map(([, v]) => zstr(v.subarray(4, 36)).toLowerCase()));
  }
  // 0 to 8: held in the hand; 11: thrown. A list counts when every entry of it is one.
  const strikes = (id: string, deep = 0): boolean => { const k = kind.get(id), l = lists.get(id); return k !== undefined ? k <= 8 || k === 11 : deep < 4 && !!l?.length && l.every((x) => strikes(x, deep + 1)); };
  for (const who of [...ARMED, 'foryn gilnith']) {
    const pack = packs.get(who);
    assert.ok(pack, `${who} is in the game`);
    assert.equal(pack.some((x) => strikes(x)), who !== 'foryn gilnith', `${who}: ${pack.join(', ')}`);
  }
});
