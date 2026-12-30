// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2383: WHO LOSES THE TRADER OF MY MANOR. The people a stronghold brings in are switched on by its owner's quest. A guest
// of the party, a stranger, a stranger with a manor of their own strikes one of them down: the owner keeps theirs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, contentRef, settle, until, eventsOf, type Friend } from './partygroup';

const HALL = 'Rethan Manor', KEY = 'c:50:1', QUEST = 'hh_stronghold', TOKEN = 41;
const refs = { [HALL.toLowerCase()]: { 'c:50:0': { id: 'lliryn fendyn', ops: ['enable', 'disable'], stages: [] } } };

const WHO = ['the owner', 'a guest beside the owner', 'a guest, the owner elsewhere', 'a stranger', 'a stranger, the owner elsewhere', 'a stranger with a manor of their own'] as const;
type Who = typeof WHO[number];

/** `told`: the killer's own game has said that no trader stands there for them (no manor, no trader). */
async function murder(t: test.TestContext, who: Who, told: boolean): Promise<{ struck: string; died: boolean; goneForOwner: boolean }> {
  const w = await groupWorld(t, {}, refs);
  w.peer.sendCellChange(HALL, 0, 0, 0);
  const g = await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === HALL);
  const epoch = (g.value as { epoch: number }).epoch;
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  a.c.sendEvent('JournalEntry', { questId: QUEST, index: 100 });
  if (who === 'a stranger with a manor of their own') b.c.sendEvent('JournalEntry', { questId: QUEST, index: 100 });
  await settle(200);
  if (who.startsWith('a guest')) w.party(a, b);
  const killer = who === 'the owner' ? a : b;
  if (!who.endsWith('elsewhere')) await w.walk(a, HALL);
  await w.walk(b, HALL);
  if (told) {
    b.c.sendEvent('ObjectEnabled', { ref: contentRef(50), cellKey: HALL, enabled: false, script: 'Strong1_Complete' });
    await settle(250);
  }
  for (const f of [a, b]) w.awake(f);
  // The simulator holds back the first blow at somebody a quest switches, asks for a private fight, and does what it is told.
  w.peer.sendEvent('ActorForkRequest', { cellKey: HALL, epoch, ref: contentRef(50), recordId: 'lliryn fendyn', playerId: killer.id, blow: true, token: TOKEN, hp: { c: 70, b: 100 } });
  const answer = (): Record<string, unknown> | undefined => eventsOf(w.peer, 'ActorForkResult').find((v) => v['token'] === TOKEN);
  await until(() => answer() !== undefined, 'the answer to the blow');
  const f = w.server.forks.all()[0], died = f !== undefined || answer()!['land'] === true;
  if (died) {
    w.peer.sendEvent('ActorDeath', { cellKey: HALL, epoch, ref: contentRef(50), ...(f ? { vphase: f.phase } : {}), deathNo: 1, killerPlayerId: killer.id, killedRecordId: 'lliryn fendyn', hitters: [killer.id] });
    await settle(700);
  }
  if (who.startsWith('a guest')) w.server.social.partyLeave(b.me.accountKey); // the owner alone, at home, the next day
  return { struck: String(answer()!['why']), died, goneForOwner: await gone(a) };

  async function gone(x: Friend): Promise<boolean> {
    await w.walk(x, '40,40'); x.c.inbox.events.length = 0; await w.walk(x, HALL);
    const state = (): Record<string, unknown> | undefined => eventsOf(x.c, 'WorldCellState').filter((v) => v['cellKey'] === HALL).at(-1);
    await until(() => state() !== undefined, 'the hall again');
    return ((state()!['deaths'] as string[]) ?? []).includes(KEY) || ((state()!['disabled'] as string[]) ?? []).includes(KEY);
  }
}

for (const who of WHO) {
  for (const told of who === 'the owner' || who === 'a stranger with a manor of their own' ? [false] : [true, false]) {
    test(`finding 2383: ${who} strikes the trader down${told ? ', whom their own game does not have' : ''}`, async (t) => {
      const r = await murder(t, who, told);
      if (who === 'the owner' || who === 'a stranger with a manor of their own') assert.ok(r.died, `the blow counts (${r.struck})`);
      if (told) assert.ok(!r.died, `the blow is held back (${r.struck})`);
      // A gap, not a rule (OT3-3821): what happens today in the first moment beside the owner. Mended, the second half of this line goes.
      assert.equal(r.goneForOwner, who === 'the owner' || (who === 'a guest beside the owner' && !told));
    });
  }
}
