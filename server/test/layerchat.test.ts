// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-503 slice 4 (layers, OFF by default): whisper and party chat reach players in ANOTHER
// layer through the shared dir's relay mailbox (persist/layerrelay.ts). Two in-process worlds
// on one shared dir stand for two layer processes.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LayerRelay } from '../src/persist/layerrelay';
import { SocialStore } from '../src/core/socialstore';
import { layerId } from '../src/gateway/layers';
import { startServer, type RunningServer } from '../src/server';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const L0 = layerId(0);
const L1 = layerId(1);
const tmp = (p: string): string => tmpDir(p);
type Chat = { channel: string; from?: string; fromId?: number; to?: string; text: string };

test('relay mailbox: per layer, oldest first, at most once across two openers, stale mail dropped', () => {
  const dir = tmp('omw-relay-');
  let now = 1_000_000;
  const a = new LayerRelay(dir, { now: () => now });
  const b = new LayerRelay(dir, { now: () => now });
  try {
    assert.ok(a.post(L1, 'whisper', { n: 1 }));
    assert.ok(a.post(L0, 'whisper', { n: 2 }));
    assert.ok(a.post(L1, 'party', { n: 3 }));
    assert.equal(a.post(L1, 'whisper', { text: 'x'.repeat(5000) }), false, 'not a chat line');
    assert.deepEqual(b.take(L1).map((m) => [m.kind, m.body['n']]), [['whisper', 1], ['party', 3]]);
    assert.deepEqual(a.take(L1), [], 'taken once, by one of the two');
    assert.deepEqual(a.take(L0).map((m) => m.body['n']), [2]);
    a.post(L1, 'whisper', { n: 4 });
    now += 61_000;
    assert.deepEqual(b.take(L1), [], 'a minute old: dropped, not delivered out of context');
  } finally { a.close(); b.close(); }
});

async function twoLayers(t: { after(fn: () => unknown): void }) {
  const sharedDir = tmp('omw-shared-');
  const layers = { enabled: true, maxLayers: 2, leaseSec: 30, relayPollMs: 50 };
  const opts = {
    requireGameData: false, port: 0, host: '127.0.0.1', sharedDir, presenceMs: 300,
    configOverride: { login: { allowHarnessAuth: true }, gateway: { layers } } as never,
  };
  const w0 = await startServer({ ...opts, dataDir: tmpDataDir(), worldId: L0 });
  t.after(() => w0.close());
  const w1 = await startServer({ ...opts, dataDir: tmpDataDir(), worldId: L1 });
  t.after(() => w1.close());
  const social = new SocialStore(sharedDir);
  t.after(() => social.close());
  return { sharedDir, w0, w1, social };
}

async function enter(t: { after(fn: () => unknown): void }, w: RunningServer, name: string): Promise<{ c: TestClient; p: Player }> {
  const c = await TestClient.connect(w.port);
  t.after(() => c.close());
  await c.joinAsNew(name, 'hunter22');
  await c.waitEvent('PlayerList');
  return { c, p: w.roster.inWorld().find((x) => x.name === name)! };
}

const chatOn = (c: TestClient, channel: string, text: string) =>
  c.waitEvent('ChatMessage', (v) => (v as Chat).channel === channel && (v as Chat).text === text);
const sawChat = (c: TestClient, text: string): boolean => c.inbox.events.some((e) => e.name === 'ChatMessage' && (e.value as Chat).text === text);

test('whisper to a player in another layer: delivered there, echoed here; a mute drops it silently', async (t) => {
  const { w0, w1, social } = await twoLayers(t);
  const a = await enter(t, w0, 'Whispa');
  const b = await enter(t, w1, 'Hearer');

  a.c.sendEvent('ChatSend', { channel: 'whisper', to: 'Hearer', text: 'across the layers' });
  const echo = (await chatOn(a.c, 'whisper', 'across the layers')).value as Chat;
  assert.equal(echo.to, 'Hearer', 'the sender\'s echo names the recipient');
  const got = (await chatOn(b.c, 'whisper', 'across the layers')).value as Chat;
  assert.equal(got.from, 'Whispa');
  assert.equal(got.fromId, undefined, 'no player id: ids are per process');

  // Nobody by that name anywhere: told so, nothing relayed.
  a.c.sendEvent('ChatSend', { channel: 'whisper', to: 'Nobodyatall', text: 'hello?' });
  await a.c.waitEvent('ChatMessage', (v) => /Nobody called Nobodyatall/.test((v as Chat).text));

  // Hearer mutes Whispa: the sender still sees the echo (a mute is not revealed), nothing arrives.
  social.addMute(b.p.accountKey, a.p.accountKey, Date.now());
  a.c.sendEvent('ChatSend', { channel: 'whisper', to: 'Hearer', text: 'muted line' });
  await chatOn(a.c, 'whisper', 'muted line');
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(sawChat(b.c, 'muted line'), false);
});

test('party chat reaches members in this layer directly and in the other layer through the relay', async (t) => {
  const { w0, w1, social } = await twoLayers(t);
  const lead = await enter(t, w0, 'Partya');
  const near = await enter(t, w0, 'Partyb');
  const far = await enter(t, w1, 'Partyc');
  const outsider = await enter(t, w1, 'Outsider');
  const id = social.createParty(lead.p.accountKey, Date.now());
  social.addPartyMember(id, near.p.accountKey, Date.now());
  social.addPartyMember(id, far.p.accountKey, Date.now());

  lead.c.sendEvent('ChatSend', { channel: 'party', text: 'regroup at the silt strider' });
  await chatOn(near.c, 'party', 'regroup at the silt strider');
  const got = (await chatOn(far.c, 'party', 'regroup at the silt strider')).value as Chat;
  assert.equal(got.from, 'Partya');
  // And back the other way.
  far.c.sendEvent('ChatSend', { channel: 'party', text: 'on my way' });
  await chatOn(lead.c, 'party', 'on my way');
  await chatOn(near.c, 'party', 'on my way');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(sawChat(outsider.c, 'regroup at the silt strider'), false, 'not a member: hears nothing');
  assert.equal(sawChat(outsider.c, 'on my way'), false);
});

test('layers off (the default): no relay store, a whisper to another process is "not online here"', async (t) => {
  const sharedDir = tmp('omw-shared-');
  const w = await startServer({ requireGameData: false, port: 0, host: '127.0.0.1', dataDir: tmpDataDir(), sharedDir });
  t.after(() => w.close());
  const a = await enter(t, w, 'Alone');
  a.c.sendEvent('ChatSend', { channel: 'whisper', to: 'Elsewhere', text: 'hi' });
  await a.c.waitEvent('ChatMessage', (v) => /Nobody called Elsewhere/.test((v as Chat).text));
  assert.equal(existsSync(join(sharedDir, 'layerrelay.db')), false);
});
