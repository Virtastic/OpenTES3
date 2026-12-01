// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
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
import { infoOrder, type Ask } from './infoorder';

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

test('s1123 on the retail masters: the engine\'s INFO order answers each step with the line the scenario expects', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { db, ex, qp, files, first: firstOf } = await infoOrder(MW!);
  const { GUILDS, AMENDS } = await scenario();
  type State = Ask & { rankIndex: number };
  // The character is in all three guilds at one rank index; journals unstarted, nothing dead.
  const first = (topic: string, st: State) => firstOf(topic, { ...st, member: Object.fromEntries(Object.values(GUILDS).map((x) => [x.faction, st.rankIndex])) });
  const base = (g: Guild): State => ({ npc: g.npc, cell: g.hall.name.toLowerCase(), member: {}, rankIndex: 0, rr: 3, expelled: 0, choice: -1, globals: {}, items: { gold_001: 0 } });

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
