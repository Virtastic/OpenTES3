// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2022 reloads the page between an ask and its answer (findings 913, 915). Without a browser, this pins the moment, what
// counts as half a brew, and what the scenario takes from Morrowind.esm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { srcMatch } from './srcassert';
import { packEvent } from '../src/proto/envelope';
import { MW, holdersOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const FILE = scenarioFile('s2022');
const gone = skipWithout(FILE), skip = retailSkip(FILE);
type Pack = { herbs: number[]; potions: number };
type M = { managedPeer: boolean; serverEnv: Record<string, string>; CLAIMS: Record<string, string>; RTT_MS: number; LEAVE_MS: number; TOO_LATE_MS: number;
  CELL: string; MORTAR: string; HERBS: string[]; POTION: string; LYING: string[]; SPEAKER: string;
  STRONG: { mortar: string; herbs: string[]; potion: string }; GIFT: string; leaveOnArrival(w: unknown, name: string): number;
  leaveAfter(w: unknown, name: string, ms: number): number; brewWrong(was: Pack, now: Pack): string;
  KEEP: string; OPENER: string; TWICE: string; GIFT_MS: number; deafSaid(said: string[], ms: number): Record<string, string>; BASKET: string; TAKES: string[]; firstWord(w: unknown, items: string[]): number;
  SAME: string; AWAY: { cell: string; back: string }; MOVE_MS: number; STAYS_MS: number; watchTalk(w: unknown): number; talkSaid(t: unknown): { skip?: string; fail?: string }; telemetryWrong(lines: string[], who: string): string | { skip: string } };
const load = async () => await scenarioExports(FILE!) as unknown as M;

test('s2022: a JOURNEY.md row, fourteen findings, and a reload between the ask and the answer', { skip: gone }, async () => {
  const m = await load();
  assert.equal(m.managedPeer, true);
  srcMatch(journeyText(), journeyRow('s2022'), 'JOURNEY.md has the row');
  assert.deepEqual(Object.keys(m.CLAIMS), ['735', '913', '914', '915', '1120', '1542', '1559', '1890', '2164', '2168', '2208', '2210', '2507', '2522']);
  assert.equal(Number(m.serverEnv.OMWMP_NET_DELAY_MS), m.RTT_MS);
  assert.ok(m.MOVE_MS <= m.RTT_MS - 100, 'the move is ordered before the answer can be there');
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

test('s2022: a deaf page hears nothing, is heard, and what it said stays for the next one', { skip: gone }, async () => {
  const m = await load(), { deafLine } = await import(pathToFileURL(join(dirname(FILE!), '_deadline.mjs')).href) as unknown as { deafLine(w: unknown, key: string): string };
  const kept = new Map<string, string>(), out: unknown[] = [];
  let heard = 0;
  const sock = { readyState: 1, onmessage: () => { heard++; }, send: (d: unknown) => { out.push(d); } };
  const w = { __omwSock: sock as unknown, sessionStorage: { setItem: (k: string, x: string) => { kept.set(k, x); } } };
  assert.notEqual(deafLine({ ...w, __omwSock: null }, 'k'), 'ok');
  assert.equal(deafLine(w, 'k'), 'ok');
  sock.onmessage();
  assert.equal(heard, 0);
  const real = (name: string, body: string) => new Uint8Array(packEvent(7, name, Buffer.from(body)));
  for (const d of ['text', real('ObjectSpawnRequest', `\x01${m.KEEP}`), real('ContainerOpRequest', `\x02${m.TWICE}`), real('PlayerItemAcquired', `\x02${m.TWICE}`), real('PlayerItemAcquired', m.GIFT)]) sock.send(d);
  assert.equal(out.length, 5, 'everything goes out');
  const said = JSON.parse(kept.get('k')!) as string[];
  assert.deepEqual(said.map((x) => x.split(' ')[0]), ['ObjectSpawnRequest', 'ContainerOpRequest', 'PlayerItemAcquired', 'PlayerItemAcquired']);
  const why = m.deafSaid(said, 3_000);
  assert.deepEqual([why['1542'], why['2164']], ['', '']);
  // The fields of a take come in any order, and the place's name is one of them (1542 on 26 December: told, and "the page never told the take").
  sock.send(real('ContainerOpRequest', `\x02${'cellKey seyda neen, arrille\'s tradehouse '.repeat(4)}iron club`));
  assert.ok((JSON.parse(kept.get('k')!) as string[]).at(-1)!.includes('iron club'));
  assert.match(why['2168']!, /no pack after it/);
  assert.equal(m.deafSaid([...said, 'PlayerInventory x'], 3_000)['2168'], '');
  assert.match(m.deafSaid(said.slice(0, 3), 3_000)['2164']!, /never told/, "the basket's greaves are not the conversation's diamond");
  const late = m.deafSaid([...said, 'PlayerInventory x'], m.GIFT_MS + 1);
  assert.ok(late['1542'] && late['2164'] && !late['2168']);
  assert.ok(m.GIFT_MS < 5_000, 'a gift counts as arrived after 5 s (finding 098)');
});

test("s2022: what is taken lies in Arrille's basket", { skip }, async () => {
  const m = await load();
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  let lies: string[] = [];
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) if (r.type === 'CONT' && zstr(sub(r, 'NAME')).toLowerCase() === m.BASKET)
    lies = r.subs.filter((x) => x[0] === 'NPCO').map((x) => zstr(x[1].subarray(4)).toLowerCase());
  for (const id of [...m.TAKES, m.OPENER, m.TWICE]) assert.equal(lies.filter((x) => x === id).length, 1, id);
  assert.ok(!m.TAKES.includes(m.OPENER) && !m.TAKES.includes(m.TWICE), 'taken already');
  assert.equal(new Set(m.TAKES).size, 9);
});

test('s2022: a talk asked for, a move, and where the window came up', { skip: gone }, async () => {
  const m = await load(), sent: unknown[] = [];
  let look = (): void => undefined, now = 100;
  const w = { WebSocket: { prototype: { send(d: unknown): void { sent.push(d); } } }, performance: { now: () => now }, setInterval: (f: () => void) => { look = f; }, omw: { state: { cell: 'here', uiMode: 'none' } } } as unknown as {
    WebSocket: { prototype: { send(d: unknown): void } }; omw: { state: { cell: string; uiMode: string } }; __s2022talk: { asked: number; ordered: number; open: string[]; from: string; there: number; stayed: number } };
  m.watchTalk(w);
  const t = w.__s2022talk;
  assert.ok(m.talkSaid(t).skip, 'nothing was asked for');
  w.omw.state.uiMode = 'Dialogue'; look(); w.omw.state.uiMode = 'none';
  assert.deepEqual(t.open, [], 'a window from before the click does not count');
  w.WebSocket.prototype.send(frame('PlayerPose')); w.WebSocket.prototype.send('DialogueLock'); assert.equal(t.asked, 0);
  w.WebSocket.prototype.send(frame('DialogueLock')); assert.equal(t.asked, 100);
  now = 300; w.WebSocket.prototype.send(frame('DialogueLock')); assert.equal(t.asked, 100, 'the first one');
  assert.equal(sent.length, 4, 'everything goes out');
  t.ordered = 100 + m.MOVE_MS + 1; assert.ok(m.talkSaid(t).skip);
  t.ordered = 150; look(); assert.match(m.talkSaid(t).skip!, /never reported/);
  // The window is up before the page says the new place: what counts is that it is still up after that.
  now = 700; w.omw.state.uiMode = 'Dialogue'; look(); assert.equal(t.there, 0);
  now = 1_000; w.omw.state.cell = 'there'; look(); assert.match(m.talkSaid(t).skip!, /went again/);
  now = 1_000 + m.STAYS_MS; look();
  assert.match(m.talkSaid(t).fail!, /here, there/);
  assert.deepEqual(m.talkSaid({ ...t, open: [], stayed: 0 }), {}, 'no window at all');
  w.omw.state.uiMode = 'none'; now = 9_000; look(); assert.equal(t.stayed, m.STAYS_MS, 'only while it is up');
});

test('s2022: what the telemetry lines have to say, and what they may not', { skip: gone }, async () => {
  const m = await load(), line = (mid = ' luaParts=sync:1.42,local:1.10 sfsWaited=voice:3/410,net:4/600', end = ' census=cells:2,refs:9,picReadMb:310') => `[telemetry] fps=60.0${mid} cell=here${end}`;
  const good = Array.from({ length: 6 }, () => line()), first = `${line()} state={"cell":"here"}`;
  assert.equal(m.telemetryWrong([first, ...good, '[sfs] slow read x'], 'brew-1'), '');
  assert.ok(typeof m.telemetryWrong([first, first, ...good.slice(2)], 'brew-1') === 'object', 'four are too few');
  const wrong = (lines: string[]): string => m.telemetryWrong(lines, 'brew-1') as string;
  assert.match(wrong(good.map(() => line(undefined, ' census=cells:2'))), /picReadMb/);
  assert.match(wrong(good.map(() => line(' sfsWaited=tex:1/2'))), /luaParts/);
  assert.match(wrong(good.map(() => line(' luaParts=sync:1.42'))), /sfsWaited/);
  assert.match(wrong([...good, line(' sfsWaited=tex/a_door.dds:1/2')]), /more than kinds/);
  assert.match(wrong([...good, `${line()} Brew-1`]), /the name/);
  assert.match(wrong([...good, line().padEnd(2_000, 'x')]), /cut off/);
  assert.equal(wrong([...good, line(undefined, ' census=cells:2,picReadMb:3 raw=').padEnd(2_000, 'x')]), '', 'OT3-3534: only the tail is lost');
});

test('s2022: the ring is an ordinary one, and somebody stands where A is taken', { skip }, async () => {
  const m = await load(), { db, items } = await retail();
  assert.ok(placesOf(db, m.AWAY.back).some((p) => p.cell === m.AWAY.cell.toLowerCase()), m.AWAY.back);
  assert.ok(!holdersOf(items, m.SAME).includes(m.BASKET), 'none comes out of the basket');
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  const ring = [...readRecords(join(MW!, 'Morrowind.esm'))].filter((r) => r.type === 'CLOT' && zstr(sub(r, 'NAME')).toLowerCase() === m.SAME);
  assert.equal(ring.length, 1); assert.equal(sub(ring[0], 'SCRI'), undefined, 'no script of its own');
});
