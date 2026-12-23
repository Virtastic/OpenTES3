// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2022 reloads the page between an ask and its answer (findings 913, 915). Without a browser, this pins the moment, what
// counts as half a brew, and what the scenario takes from Morrowind.esm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { packEvent } from '../src/proto/envelope';
import { MW, journeyRow, journeyText, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const FILE = scenarioFile('s2022');
const gone = skipWithout(FILE), skip = retailSkip(FILE);
type Pack = { herbs: number[]; potions: number };
type M = { managedPeer: boolean; serverEnv: Record<string, string>; CLAIMS: Record<string, string>; RTT_MS: number; LEAVE_MS: number; TOO_LATE_MS: number;
  CELL: string; MORTAR: string; HERBS: string[]; POTION: string; LYING: string[]; SPEAKER: string;
  STRONG: { mortar: string; herbs: string[]; potion: string }; GIFT: string; leaveOnArrival(w: unknown, name: string): number;
  leaveAfter(w: unknown, name: string, ms: number): number; brewWrong(was: Pack, now: Pack): string;
  BASKET: string; TAKES: string[]; firstWord(w: unknown, items: string[]): number };
const load = async () => await scenarioExports(FILE!) as unknown as M;

test('s2022: a JOURNEY.md row, six findings, and a reload between the ask and the answer', { skip: gone }, async () => {
  const m = await load();
  assert.equal(m.managedPeer, true);
  srcMatch(journeyText(), journeyRow('s2022'), 'JOURNEY.md has the row');
  assert.deepEqual(Object.keys(m.CLAIMS), ['735', '913', '914', '915', '1120', '1890']);
  assert.equal(Number(m.serverEnv.OMWMP_NET_DELAY_MS), m.RTT_MS);
  assert.ok(m.LEAVE_MS > m.RTT_MS / 2 + 50 && m.LEAVE_MS < m.TOO_LATE_MS && m.TOO_LATE_MS < m.RTT_MS);
});

const frame = (name: string) => {
  const b = Buffer.alloc(7 + name.length + 3, 'x');
  b[6] = name.length; b.write(name, 7, 'latin1');
  return new Uint8Array(b);
};
test('s2022: the page leaves once, after the named frame went out', { skip: gone }, async () => {
  const m = await load();
  const sent: unknown[] = [], timers: [() => void, number][] = [], kept = new Map<string, string>([['s2022', 'old']]);
  let reloads = 0;
  const w = { WebSocket: { prototype: { send: (d: unknown) => { sent.push(d); } } }, performance: { now: () => 5 }, setTimeout: (f: () => void, ms: number) => { timers.push([f, ms]); },
    sessionStorage: { setItem: (k: string, x: string) => { kept.set(k, x); }, removeItem: (k: string) => { kept.delete(k); } }, location: { reload: () => { reloads++; } } };
  m.leaveAfter(w, 'RecordCreate', m.LEAVE_MS);
  assert.equal(kept.size, 0, 'nothing left of an earlier reload');
  for (const d of ['RecordCreate', frame('PlayerInventory'), frame('RecordCreateX')]) w.WebSocket.prototype.send(d);
  assert.equal(timers.length, 0);
  w.WebSocket.prototype.send(frame('RecordCreate')); w.WebSocket.prototype.send(frame('RecordCreate'));
  assert.equal(sent.length, 5, 'every frame went out');
  assert.deepEqual(timers.map((t) => t[1]), [m.LEAVE_MS]);
  timers[0]![0]();
  assert.equal(reloads, 1);
  assert.equal(JSON.parse(kept.get('s2022')!).name, 'RecordCreate');
});

test('s2022: the page leaves when the frame with the gift comes in, once', { skip: gone }, async () => {
  const m = await load(), kept = new Map<string, string>();
  let reloads = 0;
  const hear: ((ev: { data: unknown }) => void)[] = [];
  const proto = { send: (_d: unknown) => undefined };
  const w = { WebSocket: { prototype: proto }, sessionStorage: { setItem: (k: string, x: string) => { kept.set(k, x); }, removeItem: (k: string) => { kept.delete(k); } }, location: { reload: () => { reloads++; } } };
  m.leaveOnArrival(w, 'AdminGive');
  const sock = Object.assign(Object.create(proto) as typeof proto, { addEventListener: (_: string, f: (ev: { data: unknown }) => void) => { hear.push(f); } });
  sock.send(1); sock.send(2);
  assert.equal(hear.length, 1, 'one listener for one socket');
  // As the server writes it: encodeEvent's payload behind the frame head.
  const real = (name: string) => { const f = packEvent(7, name, Buffer.from('x')); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength); };
  for (const d of ['AdminGive', real('AdminGiveX'), real('PlayerInventory')]) hear[0]!({ data: d });
  assert.equal(reloads, 0);
  hear[0]!({ data: real('AdminGive') }); hear[0]!({ data: real('AdminGive') });
  assert.equal(reloads, 1);
  assert.equal(JSON.parse(kept.get('s2022')!).name, 'AdminGive');
});

test('s2022: half a brew is wrong, a whole one and none are right', { skip: gone }, async () => {
  const m = await load(), was = { herbs: [3, 3], potions: 1 };
  assert.equal(m.brewWrong(was, was), '');
  assert.equal(m.brewWrong(was, { herbs: [2, 2], potions: 2 }), '');
  for (const now of [{ herbs: [2, 2], potions: 1 }, { herbs: [3, 3], potions: 2 }, { herbs: [2, 3], potions: 2 }, { herbs: [1, 1], potions: 3 }]) assert.notEqual(m.brewWrong(was, now), '', JSON.stringify(now));
});

test('s2022: Morrowind.esm has the shared effect, the two things that lie there unowned, and the speaker', { skip }, async () => {
  const m = await load();
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  const effects: number[][] = [], here = new Map<string, boolean>(); // id -> owned
  let mortar = false, quality = 0, cost = 0;
  const strong: number[][] = [], gmst = new Map<string, number>();
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'APPA' && id === m.MORTAR) mortar = true;
    if (r.type === 'INGR' && m.HERBS.includes(id)) effects.push([0, 1, 2, 3].map((i) => sub(r, 'IRDT')!.readInt32LE(8 + 4 * i)));
    if (r.type === 'APPA' && id === m.STRONG.mortar) quality = sub(r, 'AADT')!.readFloatLE(4);
    if (r.type === 'INGR' && m.STRONG.herbs.includes(id)) { const d = sub(r, 'IRDT')!; strong.push([0, 1, 2, 3].map((i) => d.readInt32LE(8 + 4 * i))); }
    if (r.type === 'GMST' && sub(r, 'FLTV')) gmst.set(id, sub(r, 'FLTV')!.readFloatLE(0));
    if (r.type === 'MGEF' && sub(r, 'INDX')!.readInt32LE(0) === 41) cost = sub(r, 'MEDT')!.readFloatLE(4);
    if (r.type !== 'CELL' || id !== m.CELL.toLowerCase()) continue;
    let cur = '';
    for (const [t, d] of r.subs.slice(1)) {
      if (t === 'NAME') { cur = zstr(d).toLowerCase(); here.set(cur, false); } else if (cur && (t === 'ANAM' || t === 'CNAM')) here.set(cur, true);
    }
  }
  assert.ok(mortar);
  // The strong one: both herbs have Light (41), and the skill alone, without Intelligence or Luck, brews it over a made spell's 100.
  assert.equal(strong.length, 2);
  assert.ok(strong.every((e) => e.includes(41)), JSON.stringify(strong));
  const power = 100 * quality * gmst.get('fpotionstrengthmult')! / gmst.get('fpotiont1magmult')! / cost;
  assert.ok(power > 150 && power < 1000, `magnitude ${power}`);
  assert.equal(effects.length, 2);
  assert.deepEqual(effects.map((e) => e[0]), [77, 77], 'Restore Fatigue is the first effect of both');
  for (const id of [...m.LYING, m.SPEAKER]) assert.equal(here.get(id), false, `${id} is there, owned by nobody`);
});

test('s2022: the first word about a thing is kept, whatever is said after it', { skip: gone }, async () => {
  const m = await load(), sent: unknown[] = [];
  const w = { WebSocket: { prototype: { send(d: unknown) { sent.push(d); } } } } as unknown as { WebSocket: { prototype: { send(d: unknown): void } }; __s2022first: Record<string, string> };
  const say = (name: string, body: string) => { const b = Buffer.alloc(7 + name.length + body.length); b[6] = name.length; b.write(name + body, 7, 'latin1'); w.WebSocket.prototype.send(b); };
  m.firstWord(w, ['iron club', 'iron_shield', 'iron spear']);
  say('PlayerPose', 'iron club'); say('ContainerOpRequest', '..Iron Club..'); say('PlayerItemAcquired', 'iron club'); say('PlayerInventory', 'iron club, iron_shield');
  say('ContainerOpRequest', 'iron_shield'); w.WebSocket.prototype.send('iron spear');
  assert.equal(sent.length, 6, 'everything goes out');
  assert.deepEqual(w.__s2022first, { 'iron club': 'ContainerOpRequest', iron_shield: 'PlayerInventory' });
});

test("s2022: what is taken lies in Arrille's basket", { skip }, async () => {
  const m = await load();
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  let lies: string[] = [];
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) if (r.type === 'CONT' && zstr(sub(r, 'NAME')).toLowerCase() === m.BASKET)
    lies = r.subs.filter((x) => x[0] === 'NPCO').map((x) => zstr(x[1].subarray(4)).toLowerCase());
  for (const id of m.TAKES) assert.equal(lies.filter((x) => x === id).length, 1, id);
  assert.equal(new Set(m.TAKES).size, 9);
});
