// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1023: running drains fatigue, so the bars of everybody who runs went to everybody around four times a second.
// Nobody far away can see fatigue: they are told once a second, and at once whatever does show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { barsNews, BARS_FAR_MS, type ShownBars } from '../src/core/farbars';

const PASS = 'peer-secret-1';
interface Msg { hp: { c: number; b: number }; mp: { c: number; b: number }; ft: { c: number; b: number }; speed: number; kd?: boolean; blk?: string }

test('whatever shows on a body reaches the far ones in the same report as before, and nothing else waits longer than a second', () => {
  let seed = 7;
  const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let told = 0, sent = 0;
  for (let run = 0; run < 40; run++) {
    const m: Msg = { hp: { c: 50, b: 50 }, mp: { c: 40, b: 40 }, ft: { c: 90, b: 100 }, speed: 40 };
    let last: ShownBars | undefined, seen: Msg | undefined, now = 1000, since = now;
    for (let i = 0; i < 400; i++) {
      now += 250;
      delete m.kd; delete m.blk;
      m.ft = { ...m.ft, c: Math.max(-5, Math.min(m.ft.b, m.ft.c + (rnd() < 0.6 ? -1.5 : 1) * rnd() * 3)) };
      if (rnd() < 0.1) m.mp = { ...m.mp, c: rnd() * m.mp.b };
      if (rnd() < 0.05) m.hp = { ...m.hp, c: Math.max(0, m.hp.c - rnd() * 10) };
      if (rnd() < 0.02) m.hp = { c: 50, b: 40 + Math.floor(rnd() * 20) };
      if (rnd() < 0.02) m.ft = { ...m.ft, b: 90 + Math.floor(rnd() * 20) };
      if (rnd() < 0.02) m.mp = { ...m.mp, b: 40 + Math.floor(rnd() * 5) };
      if (rnd() < 0.02) m.speed = 40 + Math.floor(rnd() * 5);
      if (rnd() < 0.02) m.kd = true;
      if (rnd() < 0.02) m.blk = 'Light Armor Hit';
      sent++;
      const news = barsNews(last, now, m);
      if (news) { last = news; seen = { hp: { ...m.hp }, mp: { ...m.mp }, ft: { ...m.ft }, speed: m.speed }; since = now; told++; }
      assert.ok(seen, 'the first report is told');
      const what = `run ${run} report ${i}`;
      assert.deepEqual(seen.hp, m.hp, `${what}: health`);
      assert.equal(seen.mp.b, m.mp.b, `${what}: the most magicka`);
      assert.equal(seen.ft.b, m.ft.b, `${what}: the most fatigue`);
      assert.equal(seen.speed, m.speed, `${what}: speed`);
      assert.equal(Math.sign(seen.ft.c), Math.sign(m.ft.c), `${what}: on their feet or not`);
      if (m.kd || m.blk) assert.ok(news, `${what}: a fall or a block is told`);
      assert.ok(now - since <= BARS_FAR_MS + 250, `${what}: ${now - since} ms old`);
    }
  }
  assert.ok(told < sent * 0.5, `${told} of ${sent} reports were told`);
});

test('a runner\'s fatigue: every report to the one beside them, one a second to the far one, a wound to both at once', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const at = async (name: string, x: number): Promise<TestClient> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name))['playerId'] as number;
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', x, 100, 0);
    return c;
  };
  const runner = await at('Runner', 100), near = await at('Near', 300), far = await at('Far', 6000);
  const id = runner.playerId;
  let seq = 0, ft = 100, hp = 50;
  const input = setInterval(() => runner.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(input));
  const report = (): void => peer.sendEvent('AvatarStatsBatch', { entries: [{ id, hp: { c: hp, b: 50 }, mp: { c: 10, b: 10 }, ft: { c: ft, b: 100 } }] });
  const heard = (c: TestClient): { hp: { c: number }; ft: { c: number } }[] => c.inbox.events.filter((e) => e.name === 'PlayerStatsDynamic' && (e.value as { id?: number }).id === id).map((e) => e.value as { hp: { c: number }; ft: { c: number } });
  const has = async (c: TestClient, ok: () => boolean, what: string): Promise<void> => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50)); assert.ok(ok(), what); };
  await new Promise((r) => setTimeout(r, 300));
  report();
  await has(far, () => heard(far).length > 0 && heard(near).length > 0, 'both know the runner\'s bars');
  const n0 = heard(near).length, f0 = heard(far).length, t0 = Date.now();
  for (let i = 0; i < 12; i++) { ft -= 1.5; report(); await new Promise((r) => setTimeout(r, 60)); }
  await has(near, () => heard(near).length >= n0 + 12, 'the one beside them hears all twelve');
  await new Promise((r) => setTimeout(r, 200));
  const most = 1 + Math.floor((Date.now() - t0) / BARS_FAR_MS);
  assert.ok(heard(far).length - f0 <= most, `the far one heard ${heard(far).length - f0} of 12 reports of nothing but fatigue, ${most} would do`);
  ft -= 1.5; hp = 30; report();
  await has(far, () => heard(far).some((m) => m.hp.c === 30 && m.ft.c === ft), 'the wound reaches the far one at once, with the fatigue of that moment');
});
