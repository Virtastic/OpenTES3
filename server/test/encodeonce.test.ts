// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-452: a relayed event is encoded once for every recipient (proto/fanout.ts), and the bytes
// each recipient gets are exactly the per-recipient packEvent ones, with its own seq.
import test from 'node:test';
import assert from 'node:assert/strict';
import { packEvent, packEnvelope, unpackEnvelope, MSG_EVENT } from '../src/proto/envelope';
import { lserEncode, jsToL, type JsLike } from '../src/proto/lser';
import { fanOut, eventPayload, fanoutStats } from '../src/proto/fanout';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const BODIES: [string, JsLike][] = [
  ['ChatMessage', { channel: 'say', from: 'Ajira', fromId: 7, text: 'n\'wah é中\u{1F600}' }],
  ['AvatarActiveSpells', { id: 3, add: [{ key: 'k1', id: 'fortify strength', effects: [0, 1], mags: [5, -1] }], remove: [] }],
  ['PlayerLeaveWorld', { id: 65535 }],
  ['WorldTime', { hours: 1234.5, sky: 1224, flag: true, neg: -3 }],
  ['Empty', {}],
];

test('the shared payload, enveloped per recipient, is byte for byte the old packEvent frame', () => {
  for (const [name, body] of BODIES) {
    const old = packEvent(41, name, lserEncode(jsToL(body)));
    assert.ok(packEnvelope(MSG_EVENT, 41, eventPayload(name, body)).equals(old), name);
    fanOut(body, (b) => {
      for (const seq of [1, 2, 0xffffffff]) {
        assert.ok(packEnvelope(MSG_EVENT, seq, eventPayload(name, b)).equals(packEvent(seq, name, lserEncode(jsToL(body)))), `${name} seq ${seq}`);
      }
    });
  }
});

test('inside fanOut the body is encoded once; outside it, and after it, every send encodes', () => {
  const body = { id: 1, text: 'hello' };
  const e0 = fanoutStats.encoded, r0 = fanoutStats.reused;
  fanOut(body, (b) => { for (let i = 0; i < 50; i++) eventPayload('ChatMessage', b); });
  assert.equal(fanoutStats.encoded - e0, 1);
  assert.equal(fanoutStats.reused - r0, 49);
  // Changed after its fan-out (even in the same turn): the next one carries the change.
  body.text = 'changed';
  fanOut(body, (b) => {
    const p = eventPayload('ChatMessage', b);
    assert.ok(packEnvelope(MSG_EVENT, 1, p).equals(packEvent(1, 'ChatMessage', lserEncode(jsToL({ id: 1, text: 'changed' })))));
  });
  // The same body under another name inside one fan-out is that name's own bytes.
  fanOut(body, (b) => {
    eventPayload('ChatMessage', b);
    assert.ok(packEnvelope(MSG_EVENT, 1, eventPayload('Other', b)).equals(packEvent(1, 'Other', lserEncode(jsToL(body)))));
  });
  const e1 = fanoutStats.encoded;
  eventPayload('ChatMessage', body);
  eventPayload('ChatMessage', body);
  assert.equal(fanoutStats.encoded - e1, 2, 'no fan-out, no sharing');
  // A bad name still refuses, shared or not.
  assert.throws(() => fanOut(body, (b) => eventPayload('bad name', b)), /bad event name/);
  assert.throws(() => eventPayload('', body), /bad event name/);
});

test('a relayed chat line reaches every listener with identical event bytes and each socket\'s own seq', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const clients: TestClient[] = [];
  for (const name of ['FanA', 'FanB', 'FanC']) {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    clients.push(c);
  }
  const raw = new Map<TestClient, Buffer[]>();
  for (const c of clients) {
    raw.set(c, []);
    c.ws.on('message', (data: Buffer, isBinary: boolean) => { if (isBinary && data.readUInt16LE(0) === MSG_EVENT) raw.get(c)!.push(Buffer.from(data)); });
  }
  const e0 = fanoutStats.encoded, r0 = fanoutStats.reused;
  clients[0]!.sendEvent('ChatSend', { text: 'one encoding for all of you' });
  for (const c of clients) await c.waitEvent('ChatMessage', (v) => (v as { text: string }).text === 'one encoding for all of you');
  const frames = clients.map((c) => raw.get(c)!.find((f) => f.includes('one encoding for all of you'))!);
  for (const f of frames) assert.ok(f, 'every listener got the line');
  // Same event bytes after the envelope...
  for (const f of frames.slice(1)) assert.ok(f.subarray(6).equals(frames[0]!.subarray(6)));
  // ...and the frame is exactly what the old per-recipient packEvent built, with this socket's seq.
  for (const f of frames) {
    const seq = unpackEnvelope(f).seq;
    assert.ok(f.equals(packEvent(seq, 'ChatMessage', f.subarray(6 + 1 + 'ChatMessage'.length))));
  }
  assert.ok(fanoutStats.reused - r0 >= 2, 'the line was encoded once and reused');
  assert.ok(fanoutStats.encoded - e0 >= 1);
});

test('OT3-525: a relayed bar report (PlayerStatsDynamic) is encoded once for the 3x3, same bytes to every viewer', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const clients: TestClient[] = [];
  for (const [name, cell] of [['BarA', '0,0'], ['BarB', '0,0'], ['BarC', '1,1'], ['BarD', '0,0']] as const) {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(cell, 100, 100, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === cell);
    clients.push(c);
  }
  const raw = new Map<TestClient, Buffer[]>();
  for (const c of clients) {
    raw.set(c, []);
    c.ws.on('message', (data: Buffer, isBinary: boolean) => { if (isBinary && data.readUInt16LE(0) === MSG_EVENT) raw.get(c)!.push(Buffer.from(data)); });
  }
  const e0 = fanoutStats.encoded, r0 = fanoutStats.reused;
  clients[0]!.sendEvent('PlayerStatsDynamic', { hp: { c: 37, b: 50 }, mp: { c: 90, b: 100 }, ft: { c: 80, b: 100 } });
  const viewers = clients.slice(1);
  for (const c of viewers) await c.waitEvent('PlayerStatsDynamic', (v) => (v as { hp: { c: number } }).hp.c === 37);
  const frames = viewers.map((c) => raw.get(c)!.find((f) => f.includes('PlayerStatsDynamic'))!);
  for (const f of frames) assert.ok(f, 'every viewer got the report');
  for (const f of frames.slice(1)) assert.ok(f.subarray(6).equals(frames[0]!.subarray(6)), 'same event bytes');
  for (const f of frames) {
    const seq = unpackEnvelope(f).seq;
    assert.ok(f.equals(packEvent(seq, 'PlayerStatsDynamic', f.subarray(6 + 1 + 'PlayerStatsDynamic'.length))));
  }
  assert.ok(fanoutStats.reused - r0 >= viewers.length - 1, 'one encoding reused for the 3x3');
  assert.ok(fanoutStats.encoded - e0 >= 1);
});
