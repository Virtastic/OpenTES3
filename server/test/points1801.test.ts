// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1801: POINTS WITH A HOUSE OR GUILD ONE HAS NOT JOINED. ModPCFacRep counts for anybody (finding 1160 keeps such
// points on the record since); a friend credited the same stage got them only as a member, so Persius Mercius's Redoran +5 or the
// Twin Lamps' +10 went to the one who talked alone. Retail part skips without the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

type Told = { factionId: string; rank: number; reputation: number; add: { rank: number; reputation: number; join?: boolean } };
const Q = (rep: Record<string, number>, raise: string[] = []) => ({ q: { stages: [10, 100], standing: { 100: { rep, raise } } } });

function credit(tables: never, quest: string, from: number, to: number) {
  const s = creditServer(['lead', 'stranger', 'member', 'thrownout'], buildEffectTables(tables, (tables as { quests: never }).quests));
  const told: Record<string, Told[]> = { stranger: [], member: [], thrownout: [] };
  for (const l of ['lead', 'stranger', 'member', 'thrownout']) s.setJournal(l, quest, from);
  for (const l of Object.keys(told)) {
    const peer = s.by(l).peer, send = peer.sendEvent.bind(peer);
    peer.sendEvent = ((n: string, b: never) => { if (n === 'FactionUpdate') told[l]!.push(b); return send(n, b); }) as typeof peer.sendEvent;
  }
  return { s, told, write: () => s.write('lead', quest, to) };
}

test('1801: a friend who is no member gets the points and no rank; a member both; so does one thrown out (finding 2370), who stays out', () => {
  const { s, told, write } = credit({ stages: {}, unattributed: [], quests: Q({ redoran: 5 }, ['redoran']) } as never, 'q', 10, 100);
  s.docOf('stranger').factions = {};
  s.docOf('member').factions = { redoran: { rank: 2, reputation: 7 } };
  s.docOf('thrownout').factions = { redoran: { rank: 2, reputation: 7, expelled: true } as never };
  write();
  assert.deepEqual(s.docOf('stranger').factions, { redoran: { rank: 0, reputation: 5 } });
  assert.deepEqual(s.docOf('member').factions, { redoran: { rank: 3, reputation: 12 } });
  assert.deepEqual(s.docOf('thrownout').factions, { redoran: { rank: 3, reputation: 12, expelled: true } });
  assert.equal(told['stranger']!.length, 1);
  const [t] = told['stranger']!;
  assert.deepEqual([t!.rank, t!.reputation, t!.add.rank, t!.add.reputation, t!.add.join], [0, 5, 0, 5, undefined], 'nobody is made a member');
  assert.deepEqual(told['member']!.map((x) => [x.rank, x.reputation, x.add.rank, x.add.reputation]), [[3, 12, 1, 5]]);
  assert.deepEqual(told['thrownout'], [{ factionId: 'redoran', rank: 3, reputation: 12 }], 'nothing in it says they are back, or out');
  // The next one on top, and a rank a line raises never makes a member.
  const again = credit({ stages: {}, unattributed: [], quests: Q({ redoran: 5 }) } as never, 'q', 10, 100);
  again.s.docOf('stranger').factions = { redoran: { rank: 0, reputation: 5 } };
  again.write();
  assert.deepEqual(again.s.docOf('stranger').factions, { redoran: { rank: 0, reputation: 10 } });
});

const skip = MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm'));
test('1801: on the retail data, quests of one guild or of none that give points with another', { skip }, async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { defaultContentList } = await import('../tools/content-args.mjs') as { defaultContentList(d: string): string[] };
  const scanned = sq.scan(defaultContentList(MW!)) as { quests: Record<string, { standing?: Record<string, { rep?: Record<string, number> }> }> };
  for (const [quest, from, to, faction, n] of [['fg_beneranbounty', 50, 100, 'redoran', 5], ['tg_masterhelm', 10, 100, 'redoran', 5]] as const) {
    assert.equal(scanned.quests[quest]!.standing?.[to]?.rep?.[faction], n, `${quest} ${to}`);
    const { s, write } = credit(scanned as never, quest, from, to);
    write();
    assert.equal(s.stageOf('stranger', quest), to);
    assert.deepEqual(s.docOf('stranger').factions[faction], { rank: 0, reputation: n }, quest);
  }
});
