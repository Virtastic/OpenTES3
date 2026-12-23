// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Phase 2b: THE PEER GETS THE WHOLE CHARACTER, not a cosmetic puppet's look. To simulate an
// avatar authoritatively it needs attributes, skills, level, spells, and the inventory WITH
// per-item state (condition/charge/soul) — the itemStates regression has bitten this
// codebase before, which is why the field exists at all. A client must never receive it:
// another player's full inventory is not the client's business.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';

async function bootWithCharacter(t: { after(fn: () => unknown): void }) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    // crime is PERSONAL by default since backlog 353; the shared-bounty test below opts in.
    configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());

  const a = await TestClient.connect(server.port);
  const welcome = await a.joinAsNew('Hera');
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  // Give the character substance: stats, an inventory with item state. (Attribute/skill/
  // spell bodies ride their own wire shapes; level + inventory are enough to pin the doc
  // -> AvatarState flow, and itemStates is the field with the regression history.)
  a.sendEvent('PlayerLevel', { level: 7 });
  a.sendEvent('PlayerInventory', {
    items: [{ id: 'iron longsword', n: 1 }, { id: 'gold_001', n: 250 }],
    itemStates: { 'iron longsword': [{ condition: 123 }] },
  });
  await new Promise((r) => setTimeout(r, 300)); // let the state family land in the doc
  return { server, a };
}

test('a joining peer receives AvatarState for every player already here', async (t) => {
  const { server, a } = await bootWithCharacter(t);
  t.after(() => a.close());

  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const got = await peer.waitEvent('AvatarState', (v) => (v as { id?: number }).id === a.playerId, 8000);
  const body = got.value as {
    id: number;
    stats?: { attributes?: Record<string, number>; skills?: Record<string, number>; level?: number };
    spells?: string[];
    inventory?: { id: string; n: number }[];
    itemStates?: Record<string, { condition?: number }[]>;
  };
  assert.equal(body.stats?.level, 7, 'a default-statted mannequin computes the wrong fight');
  assert.ok((body.inventory ?? []).some((i) => i.id === 'iron longsword'));
  // THE regression this shape exists to prevent: without per-item state every handover
  // hands back repaired gear, recharged enchantments and emptied soul gems.
  assert.equal(body.itemStates?.['iron longsword']?.[0]?.condition, 123,
    'item condition did not reach the peer — the avatar would spawn with repaired gear');
});

test('a player joining after the peer is announced to it; a CLIENT never sees AvatarState', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());

  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());

  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Iole');
  await a.waitEvent('PlayerList');
  a.sendEvent('PlayerLevel', { level: 4 });
  await new Promise((r) => setTimeout(r, 300));
  // A rejoin re-runs syncStateOnJoin with the doc now populated.
  a.close();
  await a.closed;
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinExisting('Iole');

  const got = await peer.waitEvent('AvatarState',
    (v) => ((v as { stats?: { level?: number } }).stats?.level === 4), 8000);
  assert.ok(got, 'the peer was never told about the joining character');

  // The client heard about appearance/equipment at most — never the full doc.
  const leaked = b.inbox.events.some((e) => e.name === 'AvatarState');
  assert.equal(leaked, false, "another player's full inventory reached a client");
});

// THE BOUNTY THE PEER HUNTS IS THE WORLD'S, NOT THE DOC'S. With shared crime the party has one
// record: every client sets it on its own player, so every avatar must carry it too -- and it
// must survive the next AvatarState refresh, which used to re-seed each avatar from its own doc
// (0 for everyone but the campaign it was persisted on).
test("a bounty is the criminal's own: the peer hears who, and a bystander stays clean (OT3-51)", async (t) => {
  const { server, a } = await bootWithCharacter(t);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  const wb = await b.joinAsNew('Bystander');
  b.playerId = wb['playerId'] as number;
  await b.waitEvent('PlayerList');
  b.sendEvent('PlayerLevel', { level: 2 }); // a fresh player has no doc; give the bystander one
  await new Promise((r) => setTimeout(r, 300));
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === b.playerId, 8000);

  peer.inbox.events.length = 0;
  a.sendEvent('CrimeUpdate', { bounty: 500, kind: 'murder' });
  const crime = await peer.waitEvent('CrimeUpdate');
  assert.equal((crime.value as { bounty?: number }).bounty, 500);
  assert.equal((crime.value as { byId?: number }).byId, a.playerId, 'the peer is told whose bounty it is');

  // A refresh of the BYSTANDER's avatar (any inventory change) carries their own clean record.
  b.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }] });
  const st = await peer.waitEvent('AvatarState',
    (v) => (v as { id?: number })?.id === b.playerId && (v as { inventory?: unknown[] }).inventory !== undefined);
  assert.equal((st.value as { bounty?: number }).bounty ?? 0, 0, "the criminal's bounty did not spread");
});

// ARREST. A guard that reaches a wanted avatar on the peer cannot open a dialogue there; the
// peer reports it and the OWNER's client opens the dialogue with its copy of the guard. Only
// the world peer may say so -- a client saying it would force a dialogue onto someone's screen.
test('a guard reaching an avatar on the peer reaches the owner as PlayerArrest; a client cannot forge it', async (t) => {
  const { server, a } = await bootWithCharacter(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId, 8000);
  const GUARD = { __refnum: { index: 77, contentFile: 0 } };

  server.roster.get(a.playerId!)!.bounty = 40; // finding 1864: an arrest is for somebody who owes
  a.inbox.events.length = 0;
  peer.sendEvent('PlayerArrest', { id: a.playerId, guard: GUARD });
  const got = await a.waitEvent('PlayerArrest');
  assert.ok((got.value as { guard?: unknown }).guard !== undefined, 'the guard reaches the owner');
  server.roster.get(a.playerId!)!.bounty = 0;

  // ...and a crime the avatar committed on the peer reaches the owner as an increment.
  peer.sendEvent('PlayerCrime', { id: a.playerId, bounty: 40, kind: 'assault' });
  const crime = await a.waitEvent('PlayerCrime');
  assert.deepEqual(crime.value, { bounty: 40, kind: 'assault', total: 40 }, 'the increment, kind and new record reach the owner');
  // ...with the victim's faction when there is one (backlog 144: the owner expels itself).
  peer.sendEvent('PlayerCrime', { id: a.playerId, bounty: 40, kind: 'assault', faction: 'mages guild' });
  const guild = await a.waitEvent('PlayerCrime', (v) => (v as { faction?: string }).faction !== undefined);
  assert.deepEqual(guild.value, { bounty: 40, kind: 'assault', faction: 'mages guild', total: 80 });

  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Forger');
  await b.waitEvent('PlayerList');
  a.inbox.events.length = 0;
  b.sendEvent('PlayerArrest', { id: a.playerId, guard: GUARD });
  b.sendEvent('PlayerCrime', { id: a.playerId, bounty: 5000, kind: 'murder' });
  b.sendEvent('ChatSend', { text: 'arrestfence' });
  await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'arrestfence');
  assert.equal(a.inbox.events.filter((e) => e.name === 'PlayerArrest').length, 0,
    'a client forced an arrest dialogue onto another player');
  assert.equal(a.inbox.events.filter((e) => e.name === 'PlayerCrime').length, 0,
    'a client made another player wanted');
});

// NEVER BUILD A CORPSE. A character who died and closed the tab has hp 0 on record (death is
// a flush point). The avatar the peer builds for their rejoin must not be dead on arrival, or
// its first bar report kills the player who just came back.
test("a character who left dead is handed to the peer with a sliver of health, not a corpse", async (t) => {
  const { server, a } = await bootWithCharacter(t);
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 0, b: 80 }, mp: { c: 10, b: 50 }, ft: { c: 5, b: 100 } });
  await new Promise((r) => setTimeout(r, 300));
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const got = await peer.waitEvent('AvatarState', (v) => (v as { id?: number }).id === a.playerId, 8000);
  const hp = (got.value as { stats?: { dynamic?: { hp?: { c: number; b: number } } } }).stats?.dynamic?.hp;
  assert.ok(hp && hp.c > 0 && hp.c <= 8 && hp.b === 80, `avatar seeded with hp ${JSON.stringify(hp)}: a corpse, or a full heal`);
});

// OT3-1076: ...but a death still being waited out IS a corpse. A relog inside the minute resumes
// the wait (deathwait.ts) and the client lies down for it; a body built at a sliver reported hp 3/30
// and the client's stand-up on the peer's word stood the owner up under "You have died." (s1300 on
// d302fd67). The wait's respawn (PlayerResurrect -> AvatarResurrect) stands both copies up.
test('avatarStateBody: a death with a running wait on record is handed to the peer dead; an old one at a sliver', async () => {
  const { avatarStateBody } = await import('../src/core/playerstate');
  type B = { stats: { dynamic: { hp: { c: number; b: number } } } };
  const dyn = { hp: { c: 0, b: 30 }, mp: { c: 10, b: 50 }, ft: { c: 5, b: 100 } };
  const now = Date.now();
  const waiting = avatarStateBody(1, { stats: { dynamic: dyn }, deathWait: { at: now - 20_000, until: now + 40_000 } } as never) as unknown as B;
  assert.equal(waiting.stats.dynamic.hp.c, 0, 'a corpse waiting out its minute was built alive');
  assert.equal(waiting.stats.dynamic.hp.b, 30);
  // A wait that ran out while away is still owed its respawn (onJoin arms it 1.5 s on): dead until then.
  const ranOut = avatarStateBody(1, { stats: { dynamic: dyn }, deathWait: { at: now - 90_000, until: now - 30_000 } } as never) as unknown as B;
  assert.equal(ranOut.stats.dynamic.hp.c, 0);
  const paid = avatarStateBody(1, { stats: { dynamic: dyn } } as never) as unknown as B;
  assert.equal(paid.stats.dynamic.hp.c, 3, 'a death with no wait left (paid last session) comes back at a sliver');
  const junk = avatarStateBody(1, { stats: { dynamic: dyn }, deathWait: { at: 'x', until: 5 } } as never) as unknown as B;
  assert.equal(junk.stats.dynamic.hp.c, 3, 'a malformed record is no wait');
  const alive = avatarStateBody(1, { stats: { dynamic: { ...dyn, hp: { c: 12, b: 30 } } }, deathWait: { at: now, until: now + 60_000 } } as never) as unknown as B;
  assert.equal(alive.stats.dynamic.hp.c, 12);
});

// OT3-278: THE PEER OWNS THE BARS. Only a send that seeds a body the peer does not have yet
// (a joining peer, a joining player, a replacement peer) carries current values; a mid-session
// refresh carries bases only, or its stale `c` sets the avatar's bars back to an old report.
test('avatarStateBody: join seeds carry bar currents, mid-session refreshes carry bases only', async () => {
  const { avatarStateBody } = await import('../src/core/playerstate');
  const doc = { stats: { level: 3, dynamic: { hp: { c: 40, b: 80 }, mp: { c: 10, b: 50 }, ft: { c: 0, b: 100 } } } };
  const seed = avatarStateBody(1, doc as never) as unknown as { stats: { dynamic: Record<string, { c?: number; b: number }> } };
  assert.deepEqual(seed.stats.dynamic, { hp: { c: 40, b: 80 }, mp: { c: 10, b: 50 }, ft: { c: 0, b: 100 } });
  const mid = avatarStateBody(1, doc as never, undefined, { bars: false }) as unknown as typeof seed & { stats: { level: number } };
  assert.deepEqual(mid.stats.dynamic, { hp: { b: 80 }, mp: { b: 50 }, ft: { b: 100 } });
  assert.equal(mid.stats.level, 3, 'the rest of the record still travels');
  assert.equal(doc.stats.dynamic.hp.c, 40, 'the stored doc is not mutated');
});

test('an inventory or level change mid-session sends AvatarState without current bars; the join seed has them', async (t) => {
  const { server, a } = await bootWithCharacter(t);
  t.after(() => a.close());
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 60, b: 80 }, mp: { c: 10, b: 50 }, ft: { c: 5, b: 100 } });
  await new Promise((r) => setTimeout(r, 300));
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  type Body = { id?: number; inventory?: unknown[]; stats?: { level?: number; dynamic?: Record<string, { c?: number; b?: number }> } };
  const seed = await peer.waitEvent('AvatarState', (v) => (v as Body).id === a.playerId, 8000);
  assert.equal((seed.value as Body).stats?.dynamic?.hp?.c, 60, 'the join seed carries the bars');
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 9 }] });
  const inv = await peer.waitEvent('AvatarState', (v) => (v as Body).id === a.playerId, 8000);
  const invDyn = (inv.value as Body).stats?.dynamic;
  assert.ok(invDyn && Object.values(invDyn).every((d) => d.c === undefined && typeof d.b === 'number'),
    `inventory refresh carried bars: ${JSON.stringify(invDyn)}`);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerLevel', { level: 8 });
  const lvl = await peer.waitEvent('AvatarState', (v) => (v as Body).stats?.level === 8, 8000);
  const lvlDyn = (lvl.value as Body).stats?.dynamic;
  assert.ok(lvlDyn && lvlDyn.hp?.c === undefined && lvlDyn.hp?.b === 80, `level refresh: ${JSON.stringify(lvlDyn)}`);
});

// OT3-278: attribute DAMAGE is the peer's like the bars: a mid-session refresh carries the bases only.
test('avatarStateBody: a join seed carries attribute damage, a mid-session refresh only the bases', async () => {
  const { avatarStateBody } = await import('../src/core/playerstate');
  const doc = { stats: { attributes: { strength: 50, strength_damage: 5, speed: 40, speed_damage: 0 } } };
  type B = { stats: { attributes: Record<string, number> } };
  const seed = avatarStateBody(1, doc as never) as unknown as B;
  assert.deepEqual(seed.stats.attributes, doc.stats.attributes);
  const mid = avatarStateBody(1, doc as never, undefined, { bars: false }) as unknown as B;
  assert.deepEqual(mid.stats.attributes, { strength: 50, speed: 40 });
  assert.equal(doc.stats.attributes.strength_damage, 5, 'the stored doc is not mutated');
});

// OT3-448: skill damage rides the skills map the same way, and is stripped the same way.
test('avatarStateBody: a join seed carries skill damage, a mid-session refresh only the bases', async () => {
  const { avatarStateBody } = await import('../src/core/playerstate');
  const doc = { stats: { skills: { longblade: 40, longblade_damage: 7, alchemy: 20 } } };
  type B = { stats: { skills: Record<string, number> } };
  const seed = avatarStateBody(1, doc as never) as unknown as B;
  assert.equal(seed.stats.skills.longblade_damage, 7);
  const mid = avatarStateBody(1, doc as never, undefined, { bars: false }) as unknown as B;
  assert.equal(mid.stats.skills.longblade_damage, undefined);
  assert.equal(mid.stats.skills.longblade, 40);
  assert.equal(mid.stats.skills.alchemy, 20);
  assert.equal(doc.stats.skills.longblade_damage, 7, 'the stored doc is not mutated');
});

test('a PlayerSkills skill damage is stored whole (a drain, never budgeted) and stays off a mid-session refresh', async (t) => {
  const { server, a: first } = await bootWithCharacter(t);
  let a = first;
  t.after(() => a.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number }).id === a.playerId, 8000);
  type S = { stats?: { skills?: Record<string, number> } };
  // A doc with an appearance is a made character: the Welcome below carries it back.
  a.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_02', isMale: true, class: 'nightblade', name: 'Hera' });
  a.sendEvent('PlayerSkills', { longblade: 30, alchemy: 20 }); // the baseline
  await peer.waitEvent('AvatarState', (v) => (v as S).stats?.skills?.longblade === 30, 8000);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerSkills', { longblade: 31, longblade_damage: 25, alchemy: 20 }); // +1 and a big drain
  const got = await peer.waitEvent('AvatarState', (v) => (v as S).stats?.skills?.longblade === 31, 8000);
  const skills = (got.value as S).stats!.skills!;
  assert.equal(skills.longblade_damage, undefined, `mid-session refresh carried skill damage: ${JSON.stringify(skills)}`);
  // The record holds the drain whole (+25 in one declaration would have been clamped by a raise
  // bucket): the next login restores it.
  a.close();
  await a.closed;
  a = await TestClient.connect(server.port);
  a.hello();
  await a.waitJson('SessionHelloOk');
  a.login('Hera', 'hunter22'); // joinAsNew's fixed password
  const w = await a.waitJson('SessionWelcome');
  const rec = (w['playerRecord'] as S).stats!.skills!;
  assert.equal(rec.longblade_damage, 25, JSON.stringify(rec));
  assert.equal(rec.longblade, 31);
});

// OT3-1063: a term in jail takes a point of a skill for each day. The lower skill must be the one the body fights with, now
// and after the next login, and one earned back afterwards must count.
test('skills lost in jail reach the peer and the record, and can be earned back', async (t) => {
  const { server, a: first } = await bootWithCharacter(t);
  let a = first;
  t.after(() => a.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number }).id === a.playerId, 8000);
  type S = { stats?: { skills?: Record<string, number> } };
  const reaches = async (longblade: number, security: number) => {
    peer.inbox.events.length = 0;
    a.sendEvent('PlayerSkills', { longblade, security });
    await peer.waitEvent('AvatarState', (v) => {
      const s = (v as S).stats?.skills;
      return s?.longblade === longblade && s?.security === security;
    }, 8000);
  };
  a.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_02', isMale: true, class: 'nightblade', name: 'Hera' });
  await reaches(30, 20);
  await reaches(22, 25); // thirteen days: Security rises instead
  await reaches(23, 25);
  a.close();
  await a.closed;
  a = await TestClient.connect(server.port);
  a.hello();
  await a.waitJson('SessionHelloOk');
  a.login('Hera', 'hunter22');
  const rec = ((await a.waitJson('SessionWelcome'))['playerRecord'] as S).stats!.skills!;
  assert.equal(rec.longblade, 23);
  assert.equal(rec.security, 25);
});

test('a PlayerAttributes change mid-session reaches the peer without the stale damage', async (t) => {
  const { server, a } = await bootWithCharacter(t);
  t.after(() => a.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number }).id === a.playerId, 8000);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerAttributes', { strength: 60, strength_damage: 0 });
  const got = await peer.waitEvent('AvatarState', (v) => (v as { stats?: { attributes?: Record<string, number> } }).stats?.attributes?.strength === 60, 8000);
  const attrs = (got.value as { stats: { attributes: Record<string, number> } }).stats.attributes;
  assert.equal(attrs.strength_damage, undefined, `mid-session refresh carried damage: ${JSON.stringify(attrs)}`);
});

// OT3-278: THE SERVER OWNS THE BOUNTY. A crime the peer reports is the server's to raise, and it
// tells the peer at once (CrimeUpdate byId) rather than waiting for the owner's client to send
// its own total; every AvatarState after it carries the raised figure, never the doc's older one.
test('a crime the peer reports goes back to the peer as CrimeUpdate at once, and later refreshes carry it', async (t) => {
  const { server, a } = await bootWithCharacter(t);
  t.after(() => a.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number }).id === a.playerId, 8000);
  peer.inbox.events.length = 0;
  peer.sendEvent('PlayerCrime', { id: a.playerId, bounty: 40, kind: 'assault' });
  const cu = await peer.waitEvent('CrimeUpdate', (v) => (v as { byId?: number }).byId === a.playerId, 4000);
  assert.equal((cu.value as { bounty?: number }).bounty, 40, 'the peer hears the raised bounty without the owner round trip');
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 7 }] });
  const st = await peer.waitEvent('AvatarState', (v) => (v as { id?: number }).id === a.playerId
    && Boolean((v as { inventory?: { id: string; n: number }[] }).inventory?.some((i) => i.id === 'gold_001' && i.n === 7)), 4000);
  assert.equal((st.value as { bounty?: number }).bounty, 40, 'a refresh after the crime carries it');
});
