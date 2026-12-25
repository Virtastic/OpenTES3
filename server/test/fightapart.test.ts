// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (rooms lane): ONE OF TWO IS TAKEN OUT OF THE FIGHT. Two friends fight two opponents of a quest; one of them casts Recall, dies, logs out or
// leaves the party; the other wins alone, or runs as well; whoever was away comes back while the fight goes on, or after it. Four parties at the same
// two opponents at once, each a stranger to the others. At the end nobody is left in half a fight: everybody has the deaths they were there for, sees
// whoever is alive for them, and can strike and finish what is left.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const BY_HAND = process.env.OMW_TORN_APART !== '1' && 'by hand: OMW_TORN_APART=1 (minutes, and it leans on the clock)';
const FAR = '9,9', TWO = [50, 52] as const, key = (i: number) => `c:${i}:1`;
const HOWS = ['casts Recall', 'dies', 'logs out', 'leaves the party and goes'] as const;
const THEN = ['wins alone, then the other is back', 'wins one, the other is back for the second', 'runs as well', 'wins one and runs'] as const;

async function scene(w: GroupWorld, k: number, n: number, how: typeof HOWS[number], first: boolean, then: typeof THEN[number]): Promise<string[]> {
  const bad: string[] = [], what = `${how}, ${first ? 'the leader' : 'the friend'}; who stays ${then}`;
  let a = await w.join(`Avis ${k} ${n}`), b = await w.join(`Bran ${k} ${n}`);
  const say = (s: string): void => { bad.push(`${what}: ${s}`); };
  const fact = (f: Friend, i: number) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[key(i)]?.t;
  const fight = (f: Friend) => w.server.forks.all().find((x) => x.members.includes(f.charId));
  const phase = (f: Friend) => w.server.world.avatarPhaseKey(f.me, CELL);
  const strikes = async (f: Friend, i: number): Promise<void> => {
    const struck = (): boolean => fight(f)?.actors.get(key(i))?.state === 'live';
    for (let n = 0; n < 8 && !struck(); n++) { // again, as anybody would: with four parties here every place for a fight can be taken
      w.awake(f); w.blow(f, i);
      await until(struck, '', 3_000).catch(() => {});
    }
    if (!struck()) throw new Error(`${f.name} cannot strike ${i}: ${fact(f, i)}`);
  };
  const kills = async (f: Friend, i: number): Promise<void> => {
    const x = fight(f)!;
    w.copyDies(x.phase, i, f);
    await until(() => x.actors.get(key(i))?.state !== 'live' || fact(f, i) === 'dead', `${f.name} killed ${i}`, 20_000);
  };
  try {
    w.party(a, b);
    await until(() => phase(a) === phase(b), 'together', 20_000);
    let [goes, stays] = first ? [a, b] : [b, a];
    await strikes(goes, 50);
    await strikes(stays, 52);
    await until(() => fight(goes) !== undefined && fight(goes) === fight(stays), 'one fight of two', 20_000);
    if (how === 'leaves the party and goes') w.server.social.partyLeave(goes.me.accountKey);
    if (how === 'logs out') {
      goes.c.close();
      await until(() => !w.server.roster.inWorld().some((p) => p.charId === goes.charId && p.peer === goes.me.peer), 'gone', 20_000);
    } else if (how === 'dies') {
      w.peer.sendEvent('AvatarStatsBatch', { entries: [{ id: goes.id, hp: { c: 0, b: 40 }, mp: { c: 10, b: 10 }, ft: { c: 10, b: 10 } }] });
      await until(() => w.server.playerStore.getCached(goes.charId)?.stats?.dynamic?.hp?.c === 0, 'the simulator says so', 20_000);
      goes.c.sendEvent('PlayerDeath', { n: 1 });
      await settle(500);
      await until(() => goes.c.inbox.events.some((e) => e.name === 'PlayerResurrect'), 'they stand up again', 90_000); // a friend beside them has a minute to help
      goes.c.sendEvent('PlayerStatsDynamic', { hp: { c: 40, b: 40 }, mp: { c: 10, b: 10 }, ft: { c: 10, b: 10 } });
      await w.walk(goes, FAR);
    } else await w.walk(goes, FAR);
    await settle(4600); // two passes
    if (!fight(stays)) say('the fight is over for who stays');
    const back = async (): Promise<void> => {
      if (how === 'logs out') { goes = await w.join(goes.name, true); if (first) a = goes; else b = goes; } else await w.walk(goes, CELL);
      await settle(4600);
    };
    const dead: Record<string, number[]> = { goes: [], stays: [] };
    if (then !== 'runs as well') { await kills(stays, 50); dead['stays']!.push(50); }
    if (then === 'wins alone, then the other is back') { await kills(stays, 52); dead['stays']!.push(52); await settle(2600); await back(); }
    if (then === 'wins one, the other is back for the second') {
      await back();
      if (!fight(stays)) say('the fight ended when the other came back');
      else { await kills(stays, 52); dead['stays']!.push(52); dead['goes']!.push(52); } // out of the party too: they struck him, and stand there when he falls
    }
    if (then === 'runs as well' || then === 'wins one and runs') { await w.walk(stays, FAR); await settle(4600); }
    if (how === 'logs out' && !w.server.roster.inWorld().some((p) => p.charId === goes.charId)) await back();
    // Everybody by themselves in front of the two.
    for (const f of [goes, stays]) if (w.server.social.partyMembers(f.me.accountKey).length > 1) w.server.social.partyLeave(f.me.accountKey);
    for (const f of [goes, stays]) await w.walk(f, FAR);
    await settle(4600);
    for (const f of [goes, stays]) if (fight(f)) say(`${f === goes ? 'who went' : 'who stayed'} is still in a fight`);
    for (const [who, f] of [['goes', goes], ['stays', stays]] as const) {
      await w.walk(f, CELL);
      await settle(600);
      for (const i of TWO) {
        const is = fact(f, i), seen = w.server.world.refPresentFor(f.me, CELL, key(i)), should = dead[who]!.includes(i);
        if (is === 'forked') say(`${who}: ${i} is left in a fight that is over`);
        if ((is === 'dead') !== should) say(`${who}: ${i} is ${is ?? 'alive'}, and ${should ? 'they were there when he fell' : 'they were not there'}`);
        if (!should && !seen) say(`${who}: does not see ${i}`);
        if (is === 'dead') continue;
        await strikes(f, i).then(() => kills(f, i)).then(() => until(() => fact(f, i) === 'dead', `${i} dead at last`, 20_000)).catch((e: Error) => say(`${who}: cannot finish ${i}: ${e.message}`));
      }
      await w.walk(f, FAR);
    }
  } catch (e) { say(`stopped: ${(e as Error).message}`); }
  for (const f of [a, b]) f.c.close();
  return bad;
}

test('one of two friends is taken out of a fight with two: thirty-two ways, four parties at once', { timeout: 900_000, skip: BY_HAND }, async (t) => {
  const w = await groupWorld(t);
  const all = HOWS.flatMap((how) => [true, false].flatMap((first) => THEN.map((then) => ({ how, first, then }))));
  const bad: string[] = [];
  let done = 0;
  await Promise.all([0, 1, 2, 3].map(async (k) => {
    for (const [n, s] of all.filter((_, i) => (i + (i >> 2)) % 4 === k).entries()) { bad.push(...await scene(w, k, n, s.how, s.first, s.then)); done++; }
  }));
  assert.equal(done, 32);
  await settle(2600);
  assert.equal(w.server.forks.size, 0, 'no fight without people');
  assert.equal(bad.length, 0, `${bad.length} faults:\n${bad.slice(0, 40).join('\n')}`);
});
