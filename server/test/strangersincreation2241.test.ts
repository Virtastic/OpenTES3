// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2241: the prison ship and the Census office are each newcomer's own while they make their character. A page keeps
// strangers' poses out of them, but a cell change built the body all the same once their look was known from the dock.
// Real server; what counts is what a page is sent: a cell change or a pose of somebody is a body.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const OFFICE = 'seyda neen, census and excise office', SHIP = 'imperial prison ship', DOCK = '-1,-9', TOWN = '-2,-9';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const acct = (server: Awaited<ReturnType<typeof startServer>>, c: TestClient): string => server.roster.get(c.playerId!)!.accountKey;

async function world(t: test.TestContext, cap = 50) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'peer-secret-1' }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 1000, maxVisiblePlayers: cap } as never } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, 'peer-secret-1');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  let n = 0;
  /** `creating`: as the launcher does, with an id no character has yet. */
  const come = async (name: string, creating: boolean, again = false): Promise<TestClient> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.hello(); await c.waitJson('SessionHelloOk');
    const as = creating ? { characterId: `c${String(++n).padStart(24, '0')}` } : {};
    if (again) c.login(name, 'hunter22', as); else c.register(name, 'hunter22', as);
    c.playerId = (await c.waitJson('SessionWelcome'))['playerId'] as number;
    c.sendJson({ t: 'SessionReady' });
    await c.waitEvent('PlayerList');
    c.sendEvent('PlayerAppearance', { name, race: 'dark elf', isMale: true, head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', class: 'warrior', birthsign: '' });
    if (!creating) c.sendEvent('ChargenComplete', {});
    await wait(100);
    assert.equal(server.roster.get(c.playerId)!.inChargen === true, creating, name);
    return c;
  };
  return { server, peer, come };
}
const go = async (c: TestClient, cell: string, x = 100): Promise<void> => { c.sendCellChange(cell, x, 100, 100); await wait(250); };
/** Whether `c` was sent anything since that puts `who` into the room. */
const sees = (c: TestClient, who: TestClient): boolean =>
  c.inbox.events.some((e) => e.name === 'PlayerCellChange' && (e.value as { id: number }).id === who.playerId)
  || c.inbox.batches.some((b) => b.entries.some((e) => e.id === who.playerId));
const forget = (...cs: TestClient[]): void => { for (const c of cs) { c.inbox.events.length = 0; c.inbox.batches.length = 0; } };

test('2241: two newcomers know each other from the dock; in the Census office each is alone, and outside they meet again', async (t) => {
  const { come, peer } = await world(t);
  const a = await come('Anna', true), b = await come('Berta', true);
  await go(a, SHIP); await go(b, SHIP);
  assert.ok(!sees(a, b) && !sees(b, a), 'nor on the ship');
  await go(a, DOCK, -8000); await go(b, DOCK, -8100);
  assert.ok(sees(a, b) && sees(b, a), 'on the dock they do');
  await go(a, OFFICE);
  forget(a, b, peer);
  await go(b, OFFICE);
  b.sendMove({ x: 150, y: 100, z: 100 }); a.sendMove({ x: 120, y: 100, z: 100 });
  await wait(250);
  assert.ok(!sees(a, b), 'who sits before Socucius sees nobody come in');
  assert.ok(!sees(b, a), 'and who comes in finds nobody there');
  assert.ok(sees(peer, b), 'the simulator hears of everybody');
  await go(a, TOWN, -10000); forget(a, b);
  await go(b, TOWN, -10100);
  assert.ok(sees(a, b) && sees(b, a), 'in the courtyard and the town they do');
});

test('2241: whoever has finished is not in a newcomer\'s opening either; two who have finished meet in the office as anywhere', async (t) => {
  const { come } = await world(t);
  const a = await come('Clara', false), b = await come('Doris', false), fresh = await come('Emmi', true);
  await go(fresh, DOCK, -8000);
  await go(a, OFFICE); await go(fresh, OFFICE); await go(b, OFFICE);
  a.sendMove({ x: 150, y: 100, z: 100 }); fresh.sendMove({ x: 170, y: 100, z: 100 });
  await wait(250);
  assert.ok(sees(a, b) && sees(b, a), 'friends who go back in see each other');
  assert.ok(!sees(fresh, a) && !sees(fresh, b) && !sees(a, fresh) && !sees(b, fresh));
  // Creation ends inside the office, at its door: from then on they are one more visitor.
  forget(a, b, fresh);
  fresh.sendEvent('ChargenComplete', {});
  await wait(300);
  assert.ok(sees(fresh, a) && sees(a, fresh));
});

test('2241: a reload in the middle of creation, and stepping out: from the first moment outside they see and are seen', async (t) => {
  const { come } = await world(t);
  const a = await come('Frida', true), old = await come('Gerda', true);
  await go(a, OFFICE); await go(old, OFFICE);
  old.close(); await wait(200);
  const b = await come('Gerda', true, true); // the page starts creation anew, on the ship
  await go(b, SHIP); await go(b, DOCK, -8000); await go(b, OFFICE);
  assert.ok(!sees(a, b) && !sees(b, a));
  forget(a, b);
  for (const c of [a, b]) c.sendEvent('ChargenComplete', {});
  a.sendCellChange(TOWN, -10199, -71534, 232); b.sendCellChange(TOWN, -10199, -71534, 232); // neither moves afterwards
  await wait(200);
  assert.ok(sees(a, b) && sees(b, a), 'at once, standing still');
  assert.ok(a.inbox.events.some((e) => e.name === 'PlayerAppearance' && (e.value as { id: number }).id === b.playerId), 'and with their own face');
});

test('2241: two of a party who make a character at the same time see each other in the office, as before; a stranger does not', async (t) => {
  const { come, server } = await world(t);
  const a = await come('Hanna', false), b = await come('Ilse', false), other = await come('Jutta', true);
  a.sendEvent('PartyInvite', { acct: acct(server, b) }); await wait(150);
  b.sendEvent('PartyAccept', { acct: acct(server, a) }); await wait(150);
  a.close(); b.close(); await wait(200);
  const a2 = await come('Hanna', true, true), b2 = await come('Ilse', true, true);
  for (const c of [a2, b2, other]) await go(c, DOCK, -8000);
  forget(a2, b2);
  await go(a2, OFFICE); await go(b2, OFFICE);
  forget(other); // (that the two left the dock)
  await go(other, OFFICE);
  b2.sendMove({ x: 150, y: 100, z: 100 }); await wait(200);
  assert.ok(sees(a2, b2) && sees(b2, a2), 'the party');
  assert.ok(!sees(a2, other) && !sees(other, a2) && !sees(other, b2), 'the stranger');
});

for (const [what, into, creating] of [['the office of the opening', OFFICE, true], ['a shop', "seyda neen, arrille's tradehouse", false]] as const) {
  test(`2241: whoever is not shown in a full place and goes into ${what} leaves no cell behind on the page`, async (t) => {
    const { come } = await world(t, 2);
    const all: TestClient[] = [];
    for (const [i, name] of ['Karin', 'Lotte', 'Maria', 'Nora'].entries()) { const c = await come(name, creating); await go(c, DOCK, -8000 + i * 100); all.push(c); }
    const a = all[0]!, far = all[3]!, known = all[1]!;
    await wait(200);
    forget(a);
    far.sendMove({ x: -7690, y: 100, z: 100 }); await wait(200);
    assert.ok(!sees(a, far), 'the farthest of four, two are shown');
    await go(far, into);
    assert.ok(!sees(a, far), 'a page that builds from the last cell it heard would have them stand at the door for good');
    await go(known, into);
    const told = a.inbox.events.filter((e) => (e.value as { id?: number })?.id === known.playerId).map((e) => e.name);
    assert.ok(told.includes('PlayerCellChange') && told.includes('PlayerLeaveView'), `who was shown is taken away: ${told.join(', ')}`);
  });
}
