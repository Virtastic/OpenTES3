// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1960: THE SERVER'S PARTY CREDIT, FOR THE TESTS THAT HOLD A SCENARIO'S MODEL TO IT. The playtest
// tests (s995, s996) replayed their plans through a Quests that knew only the stage lists, so every
// rule added since (the other answer of a choice 094, faction standing 086/088, items 095, where the
// writer stood 471, unwritten stages 503, a reward that differs 504) was missing on both sides and the models went stale
// unseen. Here every field of server.ts's Quests context that reads the quest tables is wired from
// the same tables; playtest.test.ts fails when server.ts has one this file does not.
// Not a test file (no .test.ts): imported by them.
import { Quests, type QuestCtx } from '../src/core/quests';
import { ContentTable } from '../src/core/content-table';
import { HelperRewards } from '../src/core/helperrewards';
import type { EffectTables } from '../src/phase/effectcheck';
import type { Player, Roster } from '../src/core/players';

/** Finding 1002: these tables as a live world holds them. The scanner numbers the masters alone, a world's content list
 *  starts with builtin.omwscripts, so an object the scanner calls c:5:1 is c:5:2 in every message of a client. A test
 *  that writes the scanner's key into the message cannot see a credit that never matches. */
export function inWorldOrder(t: EffectTables): EffectTables {
  const c = ContentTable.defaults();
  c.effectTables = { ...t };
  c.adoptContentList(['builtin.omwscripts', 'Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']);
  return c.effectTables;
}
/** The scanner's key of a placed object (`c:index:file`) as the ref a client names it by. */
export const clientRef = (scanned: string): { __refnum: { index: number; contentFile: number } } => {
  const [, index, file] = scanned.split(':').map(Number);
  return { __refnum: { index: index!, contentFile: file! + 1 } };
};

/** The fields of the server's Quests context that read the quest tables, as server.ts reads them. */
export function tableCtx(t: EffectTables): Partial<QuestCtx> {
  const at = <V>(m: Map<string, V> | undefined) => (q: string, i: number): V | undefined => m?.get(`${q}:${i}`);
  const has = (m: Map<string, Set<number>> | undefined) => (q: string, i: number): boolean => m?.get(q)?.has(i) === true;
  const together = (m: Map<string, number[][]> | undefined) => (q: string, a: number, b: number): boolean => m?.get(q)?.some((g) => g.includes(a) && g.includes(b)) === true;
  return {
    questStages: (q) => t.questStages.get(q) ?? [],
    unlistedStage: has(t.unlistedStages),
    alternativeStages: (q, a, b) => t.stageAlternatives?.get(q)?.has(`${a}:${b}`) === true,
    stageTopics: at(t.stageTopics), stageMaps: at(t.stageMaps), stageStanding: at(t.stageStanding), stageGlobals: at(t.stageGlobals), stageItems: at(t.stageItems), stageFound: at(t.stageFound), stageHandIn: at(t.stageHandIn), carriedGold: (q) => t.carriedGold?.get(q), stageFell: at(t.stageFell),
    stageWriters: at(t.stageWriters), stageLocals: at(t.stageLocals), stageScripts: at(t.stageScripts), stageSpells: at(t.stageSpells), stageSky: at(t.stageSky), stageRaises: at(t.stageRaises), stageViews: at(t.stageViews), stageThanks: at(t.stageThanks), stageLikes: at(t.stageLikes),
    finishingStage: has(t.questFinishing), choiceStage: has(t.choiceStages), dreamStage: has(t.dreamStages), bodyStage: has(t.bodyStages),
    journeyStage: has(t.journeyStages), slipStage: has(t.slipStages), unwrittenStage: has(t.unwrittenStages), pickStage: has(t.pickStages), clockStage: at(t.clockStages),
    sexStage: at(t.sexStages),
    otherRoad: (q, have, i) => t.roadStages?.get(`${q}:${have}`)?.has(i) === true,
    otherEnding: (q, a, b) => a !== b && together(t.endingGroups)(q, a, b), choiceBetween: together(t.choiceGroups),
    endingContinues: (q, a, b) => {
      const m = t.finishChains?.get(q), seen = new Set<number>(), todo = [a];
      while (m && todo.length) { const x = todo.pop()!; if (seen.has(x)) continue; seen.add(x); for (const y of m.get(x) ?? []) { if (y === b) return true; todo.push(y); } }
      return false;
    },
  } as Partial<QuestCtx>;
}

type Doc = { journal: Record<string, number>; factions: Record<string, { rank: number; reputation?: number }>; [k: string]: unknown };
/** What one write did to a member, as their own client would read it. `told`: the server's catch-up line. */
export type Seen = { stage: number | undefined; goldDelta: number; told: boolean; items: Record<string, number>; factions: string[]; rep: Record<string, number> };

/** A party in one room of a server with these tables, its characters kept in memory. */
export function creditServer(labels: string[], tables: EffectTables, opts: { cell?: string; levels?: Record<string, number>; names?: Record<string, string> } = {}) {
  const docs = new Map<string, Doc>(labels.map((l) => [l, { journal: {}, factions: {} }]));
  const zero = (): Record<string, number> => Object.fromEntries(labels.map((l) => [l, 0]));
  const gold = zero(), told = zero(), said: string[] = [];
  const items: Record<string, Record<string, number>> = Object.fromEntries(labels.map((l) => [l, {}]));
  const list = labels.map((name, i) => ({ id: i + 1, name, accountKey: name, charId: name, rank: 0, inWorld: true, cellKey: opts.cell ?? 'balmora, guild of fighters',
    lastInputAt: Date.now(), peer: { sendEvent: (n: string, b: unknown) => { if (n === 'ChatMessage' && JSON.stringify(b).includes('srv.party.quest_behind')) { told[name]!++; said.push((b as { text: string }).text); } } } }) as unknown as Player);
  const by = (l: string): Player => list.find((p) => p.name === l)!;
  const helper = new HelperRewards({ now: () => Date.now(), levelOf: (p) => opts.levels?.[p.name] ?? 1, mentorOk: () => true,
    give: (p, n) => { gold[p.name]! += n; }, ledger: () => undefined });
  const quests = new Quests({
    ...tableCtx(inWorldOrder(tables)),
    roster: { inWorld: () => list, activeForAccount: (k: string) => list.find((p) => p.accountKey === k) } as unknown as Roster,
    cells: { worldM7: () => ({ time: { day: 1, month: 1, year: 427, hour: 9 } }) },
    players: { getCached: (id: string) => docs.get(id), update: (id: string, fn: (d: Doc) => void) => fn(docs.get(id)!) },
    questName: (q: string) => opts.names?.[q.toLowerCase()], regressAllowed: () => false, partyMembers: () => labels, partyCreditRule: () => 'adjacent',
    helperReward: (w: Player, h: Player, q: string, i: number) => void helper.reward(w, h, q, i),
    creditItem: (m: Player, item: string, n: number) => { items[m.name]![item] = (items[m.name]![item] ?? 0) + n; },
    takeCarried: (m: Player, n: number) => { // server.ts takes no more than the pack holds; here the pack is the test's to fill
      const at = ((docs.get(m.name)!.inventory ?? []) as { id: string; n: number }[]).find((i) => i.id === 'gold_001'), k = Math.min(n, at?.n ?? 0);
      if (k > 0) { at!.n -= k; items[m.name]!['gold_001'] = (items[m.name]!['gold_001'] ?? 0) - k; }
      return k;
    },
  } as unknown as QuestCtx);
  const factionsOf = (l: string): string[] => Object.entries(docs.get(l)!.factions).filter(([, f]) => f.rank >= 1).map(([f]) => f).sort();
  const repOf = (l: string): Record<string, number> => Object.fromEntries(Object.entries(docs.get(l)!.factions).map(([f, v]) => [f, v.reputation ?? 0]));
  return {
    gold, by, factionsOf, said,
    docOf: (l: string): Doc => docs.get(l)!,
    stageOf: (l: string, q: string): number | undefined => docs.get(l)!.journal[q],
    setJournal: (l: string, q: string, idx: number | undefined): void => { if (idx === undefined) delete docs.get(l)!.journal[q]; else docs.get(l)!.journal[q] = idx; },
    /** The simulator saw a crime of theirs (PlayerCrime): it says so before the death. */
    crime: (l: string, n: number): void => quests.raiseBounty(by(l), n),
    join: (l: string, f: string): void => { docs.get(l)!.factions[f] ??= { rank: 1, reputation: 0 }; },
    /** `writer`'s own client reports `idx`: what every member's client shows after it. */
    write(writer: string, q: string, idx: number): Record<string, Seen> {
      const g0 = { ...gold }, t0 = { ...told }, i0 = structuredClone(items), r0 = Object.fromEntries(labels.map((l) => [l, repOf(l)]));
      quests.handleEvent(by(writer), 'JournalEntry', new Map<string, unknown>([['questId', q], ['index', idx]]) as never);
      const less = (a: Record<string, number>, b: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(a).map(([k, n]) => [k, n - (b[k] ?? 0)] as const).filter(([, n]) => n !== 0));
      return Object.fromEntries(labels.map((l) => [l, { stage: docs.get(l)!.journal[q], goldDelta: gold[l]! - g0[l]!, told: told[l]! > t0[l]!,
        items: less(items[l]!, i0[l]!), factions: factionsOf(l), rep: less(repOf(l), r0[l]!) }]));
    },
  };
}
