// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1030: s1123 plays the Fighters', Mages' and Thieves' rank-ups for two players (one qualified,
// one not, at the same officer) and the Thieves' readmission. Which "advancement" line answers is
// decided by the engine's INFO order and filters (RankRequirement, PC rank, the speaker's rank, a
// choice, a journal), so this pins, without a browser: the scenario's shape (a unique id, the
// JOURNEY.md row, the logged seams), and on the retail masters (skipped without them) that, walking
// each topic in file order the way the engine does, the qualified rank-1 member hears the raise the
// scenario expects, a member short of the next rank hears one of its refusals, a rank-2 Thief short
// of rank 3 hears a refusal, and an expelled Thief with ExpThievesGuild 0 and 1000 gold is offered
// the menu whose choice 1 is the 1000-gold readmission; each officer is placed in its hall at the
// rank the lines need; each hall holds the trip's via ref near the arrival spot; and the matrix
// planner's rank plans (OT3-1035) name the same raises.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1123-guild-rank-ups-readmission.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

type Guild = { faction: string; name: string; npc: string; skill: string; hall: { name: string; at: number[]; via: string }; raise: string; refuse: string[] };
const scenario = async () => await import(pathToFileURL(FILE).href) as { GUILDS: Record<string, Guild>; AMENDS: { menu: string; paid: string; fine: number; global: string } };

test('s1123: one scenario of that id, three guilds and a readmission, the seams logged, documented in JOURNEY.md', { skip }, async () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1123-/.test(f)), ['s1123-guild-rank-ups-readmission.mjs']);
  const s = src();
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /seam\(ctx, c, 'rank 1 in the Fighters, Mages and Thieves Guilds by the faction: hook/);
  assert.match(s, /seam\(ctx, c, `\$\{g\.faction\}'s next rank met by hooks/);
  assert.match(s, /seam\(ctx, b, `expelled from the \$\{TG\.faction\} by the factionexpel: hook/);
  // Both ask at once: A expects the raise, B is judged afterwards against the refusals.
  assert.match(s, /Promise\.all\(\[\s+converse\(ctx, a, g\.npc, \[\{ topic: 'advancement', expectInfo: g\.raise \}\]/);
  const { GUILDS, AMENDS } = await scenario();
  assert.deepEqual(Object.keys(GUILDS), ['fighters', 'mages', 'thieves']);
  assert.equal(AMENDS.fine, 1000);
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  assert.match(journey, /^\| s1123 \| s1123-guild-rank-ups-readmission\.mjs \|/m, 'JOURNEY.md has the s1123 row');
});

type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
type Info = { id: string; actor?: string; faction?: string; rank: number; result: string; pcFaction?: string; conds: Cond[] };
type State = { npc: string; npcFaction: string; npcRank: number; cell: string; member: string[]; rankIndex: number; rr: number; expelled: number; choice: number; globals: Record<string, number>; items: Record<string, number> };

test('s1123 on the retail masters: the engine\'s INFO order answers each step with the line the scenario expects', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    dials: Map<string, { infos: Map<string, Info> }>; refsById: Map<string, { refKey: string; cell: string }[]>; placed: Map<string, { id: string; cell: string; pos: number[] }> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const qp = await import('../tools/quest-plans.mjs' as string) as {
    decodeCond: (c: Cond) => { kind: string; fn?: number; name: string; cmp: string; value: number }; compare: (l: number, cmp: string, v: number) => boolean;
    loadExtras: (f: string[]) => { infos: Map<string, { pcRank: number }>; npcs: Map<string, { faction?: string; rank?: number }>; factions: Map<string, { skills: number[] }> };
    buildPlans: (f: string[], o: object) => { plans: { id: string; kind: string; steps: { expectInfo?: string }[] }[] }; SKILLS: string[] };
  const files = defaultContentList(MW!);
  const db = load(files);
  const ex = qp.loadExtras(files);
  const { GUILDS, AMENDS } = await scenario();

  /** Does INFO `i` answer in state `st`? The filters these topics use: the speaker, its faction and
   *  rank, the cell, the PC faction and rank (the character is in all three guilds at one rank),
   *  RankRequirement (2), SameFaction (46), PCExpelled (39), Choice (50), journals (none started),
   *  globals, items, Dead (none) and NotId; any other filter: no. */
  const holds = (i: Info & { cell?: string }, st: State) => {
    if (i.actor && i.actor !== st.npc) return false;
    if (i.faction && (i.faction !== st.npcFaction || st.npcRank < i.rank)) return false;
    if (i.cell && !st.cell.startsWith(i.cell)) return false;
    if (i.pcFaction && !st.member.includes(i.pcFaction)) return false;
    if ((ex.infos.get(i.id)?.pcRank ?? -1) > st.rankIndex) return false;
    for (const c of i.conds.map(qp.decodeCond)) {
      let v: number | undefined;
      if (c.kind === 'func') v = ({ 2: st.rr, 46: 1, 39: st.expelled, 50: st.choice } as Record<number, number>)[c.fn!];
      else if (c.kind === 'journal') v = 0;
      else if (c.kind === 'global') v = st.globals[c.name] ?? 0;
      else if (c.kind === 'item') v = st.items[c.name] ?? 0;
      else if (c.kind === 'dead') v = 0;
      else if (c.kind === 'notId') v = c.name === st.npc ? 0 : 1;
      if (v === undefined || !qp.compare(v, c.cmp, c.value)) return false;
    }
    return true;
  };
  const first = (topic: string, st: State) => [...db.dials.get(topic)!.infos.values()].find((i) => holds(i, st));
  const base = (g: Guild): State => {
    const n = ex.npcs.get(g.npc)!;
    return { npc: g.npc, npcFaction: n.faction!, npcRank: n.rank!, cell: g.hall.name.toLowerCase(), member: Object.values(GUILDS).map((x) => x.faction), rankIndex: 0, rr: 3, expelled: 0, choice: -1, globals: {}, items: { gold_001: 0 } };
  };

  for (const g of Object.values(GUILDS)) {
    // The officer belongs to the guild at the rank the lines want of their speaker.
    assert.equal(ex.npcs.get(g.npc)?.faction, g.faction, `${g.npc} is in the ${g.faction}`);
    const raise = db.dials.get('advancement')!.infos.get(g.raise)!;
    assert.ok(raise, `INFO ${g.raise} is an advancement line`);
    assert.match(raise.result, /^\s*PCRaiseRank/im, `${g.raise} raises the rank`);
    // The qualified rank-1 member hears the raise; one short of the next rank (RankRequirement 0,
    // 1 or 2) hears one of the refusals, which raise nothing.
    assert.equal(first('advancement', base(g))?.id, g.raise, `${g.faction}: a qualified rank-1 member hears ${g.raise}`);
    const refusals = [0, 1, 2].map((rr) => first('advancement', { ...base(g), rr })?.id);
    assert.deepEqual(refusals, g.refuse, `${g.faction}: RankRequirement 0/1/2 are answered by the refusals the scenario accepts`);
    for (const id of g.refuse) assert.doesNotMatch(db.dials.get('advancement')!.infos.get(id)!.result, /pcraiserank/i);
    // The skill the scenario raises is the guild's first favoured one.
    assert.equal(qp.SKILLS[ex.factions.get(g.faction)!.skills[0]!], g.skill, `${g.faction}'s first favoured skill`);
    // The hall: the officer stands there, beside the arrival spot, and the via ref is in the hall.
    const at = (db.refsById.get(g.npc) ?? []).map((r) => db.placed.get(r.refKey)!);
    assert.equal(at.length, 1);
    assert.equal(at[0]!.cell, g.hall.name.toLowerCase(), `${g.npc} stands in "${g.hall.name}"`);
    assert.ok(Math.hypot(at[0]!.pos[0]! - g.hall.at[0]!, at[0]!.pos[1]! - g.hall.at[1]!) < 150, `the arrival spot is beside ${g.npc}`);
    assert.ok((db.refsById.get(g.hall.via) ?? []).some((r) => r.cell === g.hall.name.toLowerCase()), `${g.hall.via} has a ref in "${g.hall.name}"`);
  }
  // A, rank 2 in the Thieves Guild and short of rank 3's reputation, is refused, never answered
  // as an expelled member.
  const tg = GUILDS.thieves!;
  assert.ok(tg.refuse.includes(first('advancement', { ...base(tg), rankIndex: 1, rr: 1 })!.id), 'a rank-2 Thief short of rank 3 hears a refusal');
  // The readmission: expelled, first offence, the fine in the pack.
  const out = { ...base(tg), expelled: 1, items: { gold_001: AMENDS.fine } };
  assert.equal(first('make amends', out)?.id, AMENDS.menu, 'an expelled Thief with ExpThievesGuild 0 and 1000 gold is offered the first-offence menu');
  assert.match(db.dials.get('make amends')!.infos.get(AMENDS.menu)!.result, /Choice "Pay it" 1/i);
  assert.equal(first('make amends', { ...out, choice: 1 })?.id, AMENDS.paid, 'choice 1 is the 1000-gold readmission');
  const paid = db.dials.get('make amends')!.infos.get(AMENDS.paid)!;
  assert.match(paid.result, /RemoveItem Gold_001 1000/i);
  assert.match(paid.result, /PCClearExpelled/i);
  assert.match(paid.result, new RegExp(`Set ${AMENDS.global} to ${AMENDS.global} \\+ 1`, 'i'));
  // Without the fine the menu is not offered.
  assert.notEqual(first('make amends', { ...out, items: { gold_001: 0 } })?.id, AMENDS.menu, 'a Thief without 1000 gold is not offered the menu');
  // The matrix's rank plans (OT3-1035) play the same raises.
  const plans = qp.buildPlans(files, {}).plans.filter((p) => p.kind === 'rank');
  for (const g of Object.values(GUILDS)) assert.equal(plans.find((p) => p.id === `rank:${g.faction}`)?.steps[0]?.expectInfo, g.raise, `rank:${g.faction} plays ${g.raise}`);
});
