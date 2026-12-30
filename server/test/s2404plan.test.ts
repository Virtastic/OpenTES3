// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2404 (OT3-3523) without a browser: what is red, and for which fault; when nothing is judged; and what the page hears of a trade.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { packEvent } from '../src/proto/envelope';
import { jsToL, lserEncode } from '../src/proto/lser';

interface Have { granted: number; refused: number; gold: number }
interface Trade { price: { granted: number; refused: number }; gold0: number; page: Have; record: Have; b: number }
interface Facts { sent: number; answers: { refused: boolean; heard: boolean }[] }
interface Sock { readyState: number; onmessage(e: { data: unknown }): unknown; send(d: unknown): unknown }
interface Page { __omwSock?: Sock; __s2404?: Facts & { left: number; cut: boolean } }
interface Scen { GRANTED: string; REFUSED: string; SHOP: { who: string }; halfHeard(w: Page, item: string): string; notThis(f: Facts): string | null; judgeTrade(t: Trade): string | null }
const file = scenarioFile('s2404'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2404: the granted half is paid for, and no more', { skip: gone }, async () => {
  await checkParts('s2404');
  const { judgeTrade: j } = await load(), ok: Have = { granted: 1, refused: 0, gold: 683 };
  const good: Trade = { price: { granted: 117, refused: 234 }, gold0: 800, page: ok, record: ok, b: 1 };
  const all = (o: Partial<Have>): Trade => ({ ...good, page: { ...ok, ...o }, record: { ...ok, ...o } });
  assert.equal(j(good), null);
  assert.equal(j(all({ gold: 684 })), null, 'a coin of rounding');
  assert.equal(j(all({ gold: 449 })), 'paid for what was refused: 351 gold, 117 wanted', 'without the mend');
  assert.match(j(all({ refused: 1, gold: 449 }))!, /^A has what was refused/, 'finding 2163, on the Christmas images when the grant was heard first');
  assert.match(j(all({ gold: 800 }))!, /^granted, and not paid for/);
  assert.match(j(all({ gold: 917 }))!, /^paid -117 gold/, 'given back twice');
  for (const bad of [all({ granted: 0 }), { ...good, record: { ...ok, gold: 449 } }, { ...good, record: { ...ok, refused: 1 } }, { ...good, b: 0 }]) assert.ok(j(bad), JSON.stringify(bad));
});

test('s2404: judged only when one of two answers was heard, and one was a refusal', { skip: gone }, async () => {
  const { notThis } = await load(), yes = { refused: false, heard: true }, no = { refused: true, heard: false };
  assert.equal(notThis({ sent: 2, answers: [yes, no] }), null);
  assert.equal(notThis({ sent: 2, answers: [{ ...no, heard: true }, { ...yes, heard: false }] }), null);
  for (const f of [{ sent: 2, answers: [yes] }, { sent: 1, answers: [yes] }, { sent: 2, answers: [yes, { ...yes, heard: false }] }, { sent: 2, answers: [{ ...yes, heard: false }, no] }, { sent: 0, answers: [] }]) assert.ok(notThis(f), JSON.stringify(f));
});

test('s2404: the page hears the first answer and then nothing, and nothing of the other purchase before', { skip: gone }, async () => {
  const { halfHeard, REFUSED, GRANTED } = await load(), got: string[] = [], out: string[] = [];
  const frame = (name: string, body: Record<string, unknown>): ArrayBuffer => { const b = packEvent(1, name, lserEncode(jsToL(body as never))); return new Uint8Array(b).buffer as ArrayBuffer; };
  const name = (d: unknown): string => { const u = new Uint8Array(d as ArrayBuffer); return String.fromCharCode(...u.slice(7, 7 + u[6]!)); };
  const s: Sock = { readyState: 1, onmessage: (e) => got.push(name(e.data)), send: (d) => out.push(name(d)) }, w: Page = {};
  assert.notEqual(halfHeard(w, REFUSED), 'ok', 'no socket');
  w.__omwSock = s;
  assert.equal(halfHeard(w, REFUSED), 'ok');
  s.onmessage({ data: frame('ContainerUpdate', { delta: { itemId: REFUSED, dn: -1 } }) });
  s.onmessage({ data: frame('ContainerUpdate', { delta: { itemId: GRANTED, dn: 1 } }) });
  for (const itemId of [GRANTED, REFUSED]) s.send(frame('ContainerOpRequest', { itemId, op: 'take' }));
  s.onmessage({ data: frame('ContainerOpResult', { opId: 1, ok: true, stateSeq: 3 }) });
  s.onmessage({ data: frame('ContainerOpResult', { opId: 2, ok: false, reason: 'gone', stateSeq: 3 }) });
  s.onmessage({ data: frame('ContainerUpdate', { delta: { itemId: GRANTED, dn: -1 } }) });
  s.send(frame('PlayerInventory', {}));
  assert.deepEqual(got, ['ContainerUpdate', 'ContainerOpResult']);
  assert.deepEqual(out, ['ContainerOpRequest', 'ContainerOpRequest']);
  assert.deepEqual(w.__s2404, { sent: 2, left: 1, cut: true, answers: [{ refused: false, heard: true }, { refused: true, heard: false }] });
});

test('s2404: only B brings the two things', { skip }, async () => {
  const { items } = await retail(), { GRANTED, REFUSED, SHOP } = await load(), his = items.get(SHOP.who);
  assert.ok(his, SHOP.who);
  for (const id of [GRANTED, REFUSED]) assert.ok(!his.items.includes(id), id);
});
