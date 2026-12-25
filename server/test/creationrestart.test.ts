// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 552: A PAGE RELOADED IN CHARACTER CREATION COULD NEVER FINISH IT. The reload
// starts the opening again (a creation is not saved) under the SAME character id, and the world
// remembered what that id had already taken: the courtyard barrel was empty for it. The door to the
// captain does not open without the ring in that barrel (CharGenDoorEnterCaptain: "Check the barrel
// to your left, and get the ring inside"), so the character was stuck there for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { PlayerStore } from '../src/persist/playerstore';
import { CHARGEN_EXTERIORS, isChargenArea, isChargenCell } from '../src/core/movement';

const PASS = 'peer-secret-cr';
const DOCK = '-2,-9';
const BARREL = { __refnum: { index: 172851, contentFile: 0 } }; // "chargen barrel fatigue"
const FLOWER = { __refnum: { index: 119999, contentFile: 0 } }; // any loose thing in the courtyard
const RING = 'ring_keley';
const ID = 'c' + 'ab'.repeat(12); // a provisional id: the launcher's, no slot until creation ends

async function world(t: test.TestContext) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange(DOCK, 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey?: string }).cellKey === DOCK, 5000);
  peer.sendEvent('ContainerOpen', { ref: BARREL, cellKey: DOCK, contents: [{ id: RING, n: 1 }] });
  const enter = async (auth: (c: TestClient) => void) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.hello();
    await c.waitJson('SessionHelloOk');
    auth(c);
    const w = await c.waitJson('SessionWelcome');
    c.sendJson({ t: 'SessionReady' });
    c.sendCellChange(DOCK, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.charId === ID && p.peer !== undefined && p.cellKey === DOCK && p.id === w['playerId']), 'arrived');
    return { c, w };
  };
  const barrel = async (c: TestClient) => {
    c.inbox.events.length = 0;
    c.sendEvent('ContainerOpen', { ref: BARREL, cellKey: DOCK });
    return ((await c.waitEvent('ContainerState')).value as { items?: { id: string }[] }).items ?? [];
  };
  let op = 0;
  const take = async (c: TestClient, name: string, body: Record<string, unknown>) => {
    const opId = ++op;
    c.sendEvent(name, { opId, cellKey: DOCK, ...body } as never);
    const r = await c.waitEvent(name === 'ObjectTakeRequest' ? 'ObjectTakeResult' : 'ContainerOpResult', (v) => (v as { opId: number }).opId === opId);
    return (r.value as { ok: boolean }).ok;
  };
  const takeRing = (c: TestClient) => take(c, 'ContainerOpRequest', { ref: BARREL, op: 'take', itemId: RING, n: 1 });
  const takeFlower = (c: TestClient) => take(c, 'ObjectTakeRequest', { ref: FLOWER });
  const login = (c: TestClient) => c.login('Newbie', 'hunter22', { characterId: ID });
  return { server, enter, barrel, takeRing, takeFlower, login };
}

for (const how of ['after the old page closed', 'over the old page, still open'] as const) {
  test(`creation started again ${how}: the ring is back in the barrel`, async (t) => {
    const w = await world(t);
    const one = await w.enter((c) => c.register('Newbie', 'hunter22', { characterId: ID }));
    assert.deepEqual((await w.barrel(one.c)).map((i) => i.id), [RING]);
    assert.equal(await w.takeRing(one.c), true);
    assert.equal(await w.takeFlower(one.c), true);
    assert.deepEqual(await w.barrel(one.c), [], 'taken once in this run');
    w.server.playerStore.update(ID, (d) => { d.topics = ['an old run']; d.facts = { [DOCK]: { 'c:5:0': { t: 'dead' } } }; });
    if (how === 'after the old page closed') { one.c.close(); await one.c.closed; }

    const two = await w.enter(w.login); // F5: a new game, the same id
    assert.deepEqual((await w.barrel(two.c)).map((i) => i.id), [RING], 'the captain\'s door needs it');
    assert.equal(await w.takeRing(two.c), true);
    assert.equal(await w.takeFlower(two.c), true, 'and what lay in the yard');
    const doc = w.server.playerStore.getCached(ID);
    assert.equal(doc?.topics, undefined, 'nothing of the first run is on the record');
    assert.equal(doc?.facts?.[DOCK], undefined);
  });
}

test('a dropped link in creation goes on where it was: nothing is handed out twice', async (t) => {
  const w = await world(t);
  const one = await w.enter((c) => c.register('Newbie', 'hunter22', { characterId: ID }));
  await w.barrel(one.c);
  assert.equal(await w.takeRing(one.c), true);
  one.c.close();
  await one.c.closed;
  const two = await w.enter((c) => c.sendJson({ t: 'SessionResume', token: one.w['sessionToken'] }));
  assert.deepEqual(await w.barrel(two.c), []);
  assert.equal(await w.takeFlower(two.c), true);
  // ...and once creation is over, the finished character keeps what it took, at every login.
  two.c.sendEvent('ChargenComplete', { name: 'Ada' });
  await two.c.waitUntil(() => w.server.roster.inWorld().some((p) => p.charId === ID && p.inChargen === false), 'finished');
  two.c.close();
  await two.c.closed;
  const three = await w.enter(w.login);
  assert.deepEqual(await w.barrel(three.c), []);
  assert.equal(await w.takeFlower(three.c), false);
});

test('only a creation is started over: a record that stands out in the world is kept', () => {
  const dir = tmpDataDir();
  const store = new PlayerStore(dir);
  store.update('away', (d) => { d.position = { cellKey: 'Balmora, Guild of Mages', x: 0, y: 0, z: 0 }; d.topics = ['balmora']; }, 'now');
  store.update('dock', (d) => { d.position = { cellKey: DOCK, x: 0, y: 0, z: 0 }; d.topics = ['balmora']; }, 'now');
  assert.equal(store.startOver('away', isChargenArea), false);
  assert.deepEqual(store.getCached('away')?.topics, ['balmora']);
  assert.equal(store.startOver('dock', isChargenArea), true);
  store.close();
  const again = new PlayerStore(dir);
  assert.equal(again.startOver('dock', isChargenArea), true);
  assert.equal(again.getCached('dock'), undefined, 'gone from the disk too');
  assert.equal(again.startOver('away', isChargenArea), false);
  again.close();
  assert.equal(CHARGEN_EXTERIORS.length, 9);
  for (const c of CHARGEN_EXTERIORS) assert.ok(isChargenArea(c) && !isChargenCell(c), c);
});

const HTML = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'play', 'index.html');
test('the page: a new game never presents the last page\'s resume token; any other boot keeps it', { skip: existsSync(HTML) ? false : 'no play/ here (the server image)' }, () => {
  const src = readFileSync(HTML, 'utf8');
  const from = src.indexOf("if (/[#&]mpnew=1/.test(location.hash || '')) {");
  const to = src.indexOf("return ['--skip-menu'];", from);
  assert.ok(from > 0 && to > from, 'the boot arguments are where they were');
  const boot = new Function('location', 'sessionStorage', 'localStorage', 'window', src.slice(from, to) + "return ['--skip-menu'];");
  const run = (hash: string) => {
    const gone: string[] = [];
    const store = { removeItem: (k: string) => { gone.push(k); } };
    return { args: boot({ hash }, store, store, {}) as string[], gone };
  };
  assert.deepEqual(run('#mpchar=c1&mpnew=1'), { args: ['--skip-menu', '--new-game'], gone: ['opentes3:resume', 'opentes3:resume'] });
  assert.deepEqual(run('#mpchar=c1'), { args: ['--skip-menu'], gone: [] });
});
