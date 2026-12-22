// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-159: the pure half of s996 (the agent-run playtest of the MAIN QUEST'S EARLY STAGES and the
// Mages Guild's first contract, played together by two mixed-progress parties). Kept out of the
// scenario so server/test/playtest-mq.test.ts can pin it without a browser:
//   - the layout: who is ahead, behind, never started and outside the faction, on BOTH quest lines
//     (the main quest's A1_1_FindSpymaster / A1_2_AntabolisInformant, and MG_BCShrooms);
//   - THE SCRIPT: every beat each party plays, in order, and every journal write in it (who writes
//     which stage of which quest, what the writer alone must receive), as data the scenario runs and
//     the test replays through the server's own Quests + HelperRewards;
//   - simulate(): the whole session's writes through playtest.mjs expectWrite (the server's party
//     credit rule, restated there), so the test can pin, per member, what each write must do.
// The credit rule itself, the ledger, the kill rule, the verdict and the report are playtest.mjs's
// (s995): one restatement of the server's rules, not two.
//
// THE DIALOGUE, read from Morrowind.esm (INFO ids; the first match wins):
//   the chargen captain, "duties" (journal 0)        1729913769476329813: A1_1_FindSpymaster 1,
//       the directions, the package, 87 gold. A character with no papers is never greeted with the
//       line that names "Morrowind", so "morrowind" is taught first and his answer names "duties"
//       (s444, OT3-618).
//   Caius Cosades, "report to caius cosades" (A1_2 < 1, the package carried)
//       26751152351377319357 "Perhaps you'll let me look at it?" choice 1 ->
//       43741759216181215 takes the package, choice 3 -> 1987530856903725209: A1_1 14 and
//       PCJoinFaction "Blades" (a member credited 14 is joined too, finding 088).
//   Caius, "orders" (A1_1 >= 14, level < 4)            2090431221919117613: A1_1 18 and 200 gold.
//   Caius, "orders" (A1_1 >= 18)                       16539151961972116834 Choice "Continue" 1 ->
//       14520215453172227671: A1_2_AntabolisInformant 1 (StartScript Sleepers).
//   Hasphat Antabolis (Balmora, Guild of Fighters), "favor" (A1_2 >= 1)
//       266351095457551500: A1_2 5 (the Dwemer puzzle box errand; Arkngthand is not played).
//   Ranis Athrys "join the mages guild" choice 1; Ajira "duties" -> "mushrooms": MG_BCShrooms 10;
//   four mushrooms (given: a SEAM), Ajira "mushrooms" choice 1 -> 2599357752391912393: 100 and four
//   p_restore_health_c (s480, s995).

import { QUESTS as PT_QUESTS, createLedger, expectWrite } from './playtest.mjs';

export const FIND = 'a1_1_findspymaster';
export const ANTABOLIS = 'a1_2_antabolisinformant';
export const SHROOMS = 'mg_bcshrooms';
export const BLADES = 'blades';
export const MAGES = 'mages guild';

/** What the scanner reads of the quests from Morrowind.esm (phase-quests.json; pinned field by field by
 *  playtest-mq.test.ts); the scenario uses the run's live tables when it has them (playtest.mjs
 *  questRows) and these only as the fallback. */
export const MQ_QUESTS = Object.freeze({
  [FIND]: { title: 'Report to Caius Cosades', stages: [1, 2, 5, 10, 11, 12, 14, 18, 20, 22], kind: 'main', branches: [18, 20, 22], unwritten: [20],
    choices: [[12, 14]], chains: { 18: [22], 20: [22] }, standing: { 14: { join: [BLADES] } },
    items: { 1: { bk_a1_1_caiuspackage: 1, bk_a1_1_directionscaiuscosades: 1 }, 2: { bk_a1_1_elone_to_balmora: 1 } } },
  [ANTABOLIS]: { title: 'Antabolis Informant', stages: [1, 5, 7, 10, 15, 20, 25], kind: 'main', branches: [20, 25], chains: { 20: [25] }, journey: [1],
    items: { 15: { bk_a1_2_antabolistocosades: 1 }, 25: { misc_dwrv_ark_key00: 1 } } },
  [SHROOMS]: { ...PT_QUESTS[SHROOMS], kind: 'faction', faction: MAGES },
});

export const ITEMS = Object.freeze({
  gold: 'gold_001',
  package: 'bk_a1_1_caiuspackage',
  directions: 'bk_a1_1_directionscaiuscosades',
  potion: 'p_restore_health_c',
  shrooms: Object.freeze(["ingred_bc_bungler's_bane", 'ingred_bc_hypha_facia', 'ingred_coprinus_01', 'ingred_russula_01']),
});

/** The two parties. `roles` is the order members join beyond the leader (size - 1 of them). */
export const MQ_PARTIES = Object.freeze([
  {
    id: 'm1', title: 'Seyda Neen party: a kill on the Bitter Coast, the captain, Caius, Hasphat, then the Mages Guild',
    start: 'seyda', roles: ['ahead', 'behind', 'outside', 'fresh'],
    // m1's behind member stands at A1_1 1 with its own package, where the leader stands before Caius: the
    // stages between are optional talks neither played, so the leader's 14 is CREDITED to it (finding 471)
    // with the Blades (088). Its own package stays in its pack. It then takes A1_2 1 itself.
    behindMain: { [FIND]: 1 }, behindCarries: true,
  },
  {
    id: 'm2', title: 'Balmora party: the Mages Guild, a relog, then Caius and Hasphat',
    start: 'Balmora, Guild of Mages', roles: ['behind', 'fresh', 'outside', 'ahead'],
    // m2's behind member said "No" to Caius after handing the package over (A1_1 12, written by
    // INFO 2770528437160922231). "Yes" (14) is the other answer, its own to give (finding 094): not moved.
    // The leader goes on to 18 from 14 and it is REALLY BEHIND: a GAP (helper gold, told to catch up).
    // It then says "Yes" itself: at 12 Caius asks again, with no package to hand over.
    behindMain: { [FIND]: 12 }, behindCarries: false,
  },
]);

export const ROLE_TEXT = Object.freeze({
  lead: 'leads; plays the main quest and the Mages Guild contract by real dialogue',
  ahead: 'ahead on both lines: A1_1 18 + A1_2 5 and a Blade; in the Mages Guild with the mushrooms done (100)',
  behind: 'behind on both lines: the main quest short of Caius (m1: A1_1 1 with the package, in step with its leader; m2: A1_1 12, told Caius No) and the mushrooms taken (MG 10)',
  fresh: 'in the Mages Guild, never started the contract; never on the main quest',
  outside: 'outside the Mages Guild and the Blades, on neither line',
});

const intIn = (v, lo, hi, dflt) => {
  const n = Number(v);
  return v === undefined || v === '' || !Number.isFinite(n) ? dflt : Math.min(hi, Math.max(lo, Math.round(n)));
};
const on = (v, dflt) => (v === undefined || v === '' ? dflt : !/^(0|off|false|no)$/i.test(String(v)));

/** The knobs: PLAYTEST_ON, PLAYTEST_PARTIES, PLAYTEST_SEQUENTIAL and PLAYTEST_OUT as s995 reads
 *  them; the size and the ceiling are s996's own (S996_SIZE, default 4: the ticket's 3-4;
 *  S996_TIMEOUT_MIN, default 60: the run is sized for about 45 minutes). */
export function readMqConfig(env = {}) {
  return {
    on: env.PLAYTEST_ON === '1',
    parties: intIn(env.PLAYTEST_PARTIES, 1, MQ_PARTIES.length, 2),
    size: intIn(env.S996_SIZE, 2, 5, 4),
    sequential: on(env.PLAYTEST_SEQUENTIAL, false),
    timeoutMin: intIn(env.S996_TIMEOUT_MIN, 20, 600, 60),
    out: env.PLAYTEST_OUT || '',
  };
}

/** What a member holds before the party exists (set with the test hooks: quest:, faction:,
 *  give:; nobody is credited or paid for it, s198). `journal` quest -> stage, `factions`, `items`
 *  id -> n. */
export function mqRoleState(party, role) {
  const p = MQ_PARTIES.find((x) => x.id === party);
  if (!p) throw new Error(`unknown party ${party}`);
  switch (role) {
    // m1's leader gets A1_1 1 and the package from the captain by real dialogue (the captain beat);
    // m2's leader starts in Balmora as if it had: the hooks write the stage and give the package.
    case 'lead': return p.start === 'seyda'
      ? { journal: {}, factions: [], items: {} }
      : { journal: { [FIND]: 1 }, factions: [], items: { [ITEMS.package]: 1 } };
    case 'ahead': return { journal: { [FIND]: 18, [ANTABOLIS]: 5, [SHROOMS]: 100 }, factions: [BLADES, MAGES], items: {} };
    case 'behind': return { journal: { ...p.behindMain, [SHROOMS]: 10 }, factions: [MAGES], items: p.behindCarries ? { [ITEMS.package]: 1 } : {} };
    case 'fresh': return { journal: {}, factions: [MAGES], items: {} };
    case 'outside': return { journal: {}, factions: [], items: {} };
    default: throw new Error(`unknown role ${role}`);
  }
}

/** The layout: `parties` parties of `size`. Member 0 leads; the rest take the party's roles in
 *  order. Size 4 (the default): m1 lead + ahead + behind + outside, m2 lead + behind + fresh +
 *  outside: every role of the ticket, the behind role in both (a credit in m1, a gap in m2). */
export function planMq({ parties = 2, size = 4 } = {}) {
  return MQ_PARTIES.slice(0, parties).map((p) => {
    const roles = ['lead', ...p.roles.slice(0, Math.max(1, size - 1))];
    const members = roles.map((role) => ({ label: `${p.id}-${role}`, role, ...mqRoleState(p.id, role) }));
    return {
      id: p.id, title: p.title, start: p.start, quest: FIND, quests: [FIND, ANTABOLIS, SHROOMS], faction: MAGES,
      members,
      jobs: { relog: members.find((m) => m.role === 'behind')?.label ?? members[members.length - 1].label },
      script: mqScript(p.id, roles),
    };
  });
}

// ---------------------------------------------------------------- the script
// A step: { beat, place?, write?, joins?, gets?, takes?, seam?, kill?, relog?, needs? }.
//   place  where the whole party goes first (a SEAM: PositionCell, the walk is not played)
//   write  { by: role, quest, idx }: the credited write, judged per member (expectWrite)
//   joinFirst  the writer joins the Mages Guild by real dialogue first (an outside member)
//   joins  the faction the WRITER alone joins by this write's own result script
//   gets / takes  what the WRITER alone receives / loses ({ item: n }); nobody else's pack moves
//   rep    { faction, by }: the writer's reputation moves by `by` (ModPCFacRep); nobody else's
//   needs  the beats this one needs (a failed one makes this a block, not a second failure)
const W = (by, quest, idx) => ({ by, quest, idx });

/** The beats of party `id`, for the roles present (a step whose writer is absent is dropped). */
export function mqScript(id, roles = ['lead', ...MQ_PARTIES.find((p) => p.id === id).roles]) {
  const has = (r) => roles.includes(r);
  const mg = [
    { beat: 'mg-join', joinsLead: true },
    { beat: 'mg-take', write: W('lead', SHROOMS, 10), needs: ['mg-join'] },
    { beat: 'mg-hand', write: W('lead', SHROOMS, 100), seam: 'the four mushrooms are given (give:), not gathered on the Bitter Coast',
      gets: { [ITEMS.potion]: 4 }, takes: Object.fromEntries(ITEMS.shrooms.map((s) => [s, 1])), rep: { faction: MAGES, by: 5 }, needs: ['mg-take'] },
    // Nobody's progress stops anyone else's: whoever never started takes it after the party is done.
    ...(['fresh', 'outside'].filter(has).map((r) => ({ beat: `mg-${r}-takes`, write: W(r, SHROOMS, 10), joinFirst: r === 'outside' ? MAGES : null, needs: ['mg-hand'] }))),
  ];
  const report = { beat: 'report', place: 'caius', write: W('lead', FIND, 14), joins: BLADES, takes: { [ITEMS.package]: 1 } };
  if (id === 'm1') {
    return [
      { beat: 'setup' },
      { beat: 'party', needs: ['setup'] },
      { beat: 'kill', kill: true, needs: ['party'] },
      { beat: 'captain', place: 'census', write: W('lead', FIND, 1), gets: { [ITEMS.gold]: 87, [ITEMS.package]: 1, [ITEMS.directions]: 1 }, needs: ['party'] },
      { ...report, needs: ['captain'] },
      { beat: 'orders', write: W('lead', FIND, 18), gets: { [ITEMS.gold]: 200 }, needs: ['report'] },
      { beat: 'orders2', write: W('lead', ANTABOLIS, 1), needs: ['orders'] },
      // m1's behind member was credited 14 and 18 (a Blade, without the 200 gold); it asks Caius for
      // orders itself, so the leader's next Antabolis stage (5) is credited to it.
      ...(has('behind') ? [{ beat: 'catch-up', write: W('behind', ANTABOLIS, 1), needs: ['orders2'] }] : []),
      { beat: 'hasphat', place: 'fighters', write: W('lead', ANTABOLIS, 5), needs: ['orders2'] },
      { beat: 'mg-hall', place: 'mages', needs: ['party'] },
      ...mg.map((s) => (s.beat === 'mg-join' ? { ...s, needs: ['mg-hall'] } : s)),
    ];
  }
  return [
    { beat: 'setup' },
    { beat: 'party', needs: ['setup'] },
    ...mg.map((s) => (s.beat === 'mg-join' ? { ...s, needs: ['party'] } : s)),
    ...(has('behind') ? [{ beat: 'relog', relog: true, needs: ['party'] }] : []),
    { ...report, needs: ['party'] },
    { beat: 'orders', write: W('lead', FIND, 18), gets: { [ITEMS.gold]: 200 }, needs: ['report'] },
    // m2's behind member (12) was a GAP at 18 and told to catch up: it tells Caius "Yes" itself.
    ...(has('behind') ? [{ beat: 'catch-up', write: W('behind', FIND, 14), joins: BLADES, needs: ['orders'] }] : []),
    { beat: 'orders2', write: W('lead', ANTABOLIS, 1), needs: ['orders'] },
    { beat: 'hasphat', place: 'fighters', write: W('lead', ANTABOLIS, 5), needs: ['orders2'] },
  ];
}

// ---------------------------------------------------------------- the conversations
// Each write's conversation, as the quest bot plays it (_contract.mjs converse: a topic the NPC
// does not offer is taught with the topic: hook and logged). `writes` is what the answering INFO's
// result script does, read from Morrowind.esm, and pinned against it by playtest-mq.test.ts:
// [quest, stage], plus the writer's own rewards the script hands out.
export const TALK = Object.freeze({
  captain: { npc: 'chargen captain', topic: 'duties', steps: [{ topic: 'morrowind' }, { topic: 'duties', expectInfo: '1729913769476329813' }],
    info: '1729913769476329813', writes: [FIND, 1], adds: { [ITEMS.gold]: 87, [ITEMS.package]: 1, [ITEMS.directions]: 1 } },
  report: { npc: 'caius cosades', topic: 'report to caius cosades', steps: [{ topic: 'report to caius cosades' }, { choice: 1 }, { choice: 3, expectInfo: '1987530856903725209' }],
    info: '1987530856903725209', writes: [FIND, 14], joins: BLADES, removedBefore: { info: '43741759216181215', item: ITEMS.package } },
  // After a "No" (A1_1 12) Caius asks once more, with no package to hand over.
  agree: { npc: 'caius cosades', topic: 'report to caius cosades', steps: [{ topic: 'report to caius cosades', expectInfo: '196929754891015386' }, { choice: 3, expectInfo: '1987530856903725209' }],
    info: '1987530856903725209', writes: [FIND, 14], joins: BLADES },
  orders: { npc: 'caius cosades', topic: 'orders', steps: [{ topic: 'orders', expectInfo: '2090431221919117613' }],
    info: '2090431221919117613', writes: [FIND, 18], adds: { [ITEMS.gold]: 200 } },
  orders2: { npc: 'caius cosades', topic: 'orders', steps: [{ topic: 'orders', expectInfo: '16539151961972116834' }, { choice: 1, expectInfo: '14520215453172227671' }],
    info: '14520215453172227671', writes: [ANTABOLIS, 1] },
  hasphat: { npc: 'hasphat antabolis', topic: 'favor', steps: [{ topic: 'favor', expectInfo: '266351095457551500' }],
    info: '266351095457551500', writes: [ANTABOLIS, 5] },
  join: { npc: 'ranis athrys', steps: [{ topic: 'join the mages guild' }, { choice: 1 }] },
  take: { npc: 'ajira', topic: 'mushrooms', steps: [{ topic: 'duties' }, { topic: 'mushrooms' }],
    info: '20728261851736471', writes: [SHROOMS, 10] },
  hand: { npc: 'ajira', topic: 'mushrooms', steps: [{ topic: 'mushrooms' }, { choice: 1, expectInfo: '2599357752391912393' }],
    info: '2599357752391912393', writes: [SHROOMS, 100], adds: { [ITEMS.potion]: 4 }, rep: { faction: MAGES, by: 5 } },
});

/** Which conversation a write beat plays. */
export function talkOf(beat, quest) {
  if (beat === 'catch-up') return quest === FIND ? TALK.agree : TALK.orders2;
  if (beat === 'mg-take' || /^mg-.*-takes$/.test(beat)) return TALK.take;
  if (beat === 'mg-hand') return TALK.hand;
  return TALK[beat] ?? null;
}

/** Every credited write of a plan, in order: [{ party, beat, writer (label), quest, idx }]. */
export function writesOf(plan) {
  return plan.flatMap((p) => p.script.filter((s) => s.write).map((s) => ({
    party: p.id, beat: s.beat, quest: s.write.quest, idx: s.write.idx,
    writer: p.members.find((m) => m.role === s.write.by)?.label ?? null,
  })));
}

/**
 * The whole session through the server's credit rule (playtest.mjs expectWrite), every member
 * co-present and at the keyboard, every write succeeding: what each write does to each member,
 * and where everyone ends up. `quests` quest -> row (default MQ_QUESTS). Returns
 * { steps: [{ party, beat, writer, quest, idx, rows }], journal: { label: { quest: stage } },
 *   gold: { label: helper/credit gold (the writers' own rewards are not in it) },
 *   factions: { label: [faction] } }.
 */
export function simulate(plan, { quests = MQ_QUESTS } = {}) {
  const ledger = createLedger();
  const journal = {}, gold = {}, factions = {};
  for (const p of plan) {
    for (const m of p.members) { journal[m.label] = { ...m.journal }; gold[m.label] = 0; factions[m.label] = [...m.factions]; }
  }
  const steps = [];
  for (const p of plan) {
    for (const s of p.script) {
      if (s.joinsLead) factions[p.members[0].label].push(MAGES);
      if (!s.write) continue;
      const writer = p.members.find((m) => m.role === s.write.by);
      if (!writer) continue;
      if (s.joinFirst && !factions[writer.label].includes(s.joinFirst)) factions[writer.label].push(s.joinFirst);
      const { quest, idx } = s.write;
      const members = p.members.map((m) => ({ label: m.label, cell: p.id, stage: journal[m.label][quest], factions: factions[m.label], level: 1 }));
      const rows = expectWrite({ quest, idx, row: quests[quest], writer: members.find((m) => m.label === writer.label), members, ledger });
      for (const r of rows) {
        if (r.stageAfter !== undefined && r.stageAfter !== null) journal[r.label][quest] = r.stageAfter;
        if (r.gold) gold[r.label] += r.gold;
        factions[r.label].push(...(r.gives?.join ?? []));
      }
      if (s.joins && !factions[writer.label].includes(s.joins)) factions[writer.label].push(s.joins);
      steps.push({ party: p.id, beat: s.beat, writer: writer.label, quest, idx, rows });
    }
  }
  return { steps, journal, gold, factions };
}

/** Is `faction` among a factions mirror's keys with a rank (the client's "<rank>|<rep>|<expelled>"). */
export function inFaction(mirror, faction) {
  const k = Object.keys(mirror ?? {}).find((x) => x.toLowerCase() === faction);
  return k !== undefined && mirror[k] !== null && String(mirror[k]) !== '';
}

/** The rewards of a step, judged: `before`/`after` per label { item: n } (gold and the step's items),
 *  `rows` the write's expectWrite rows. The writer moves by exactly `gets` - `takes` (gold too: its own
 *  reward and nothing else; nobody pays the writer of a stage helper gold for it); a credited member by
 *  exactly the items the credit brings (creditGives: never what the line takes); every other member's
 *  items do not move at all. Their gold is judgeWrite's (helper gold, exact). */
export function judgeRewards(step, writerLabel, labels, before, after, rows = []) {
  const out = [];
  const given = Object.fromEntries(rows.filter((r) => r.kind === 'credit').map((r) => [r.label, r.gives?.items ?? {}]));
  const want = (label, item) => {
    if (label !== writerLabel) return given[label]?.[item] ?? 0;
    return (step.gets?.[item] ?? 0) - (step.takes?.[item] ?? 0);
  };
  // The writer's gold is always judged (exactly: nothing but its own reward), the rest only for
  // the items the step names.
  const items = [...new Set([ITEMS.gold, ...Object.keys(step.gets ?? {}), ...Object.keys(step.takes ?? {}), ...Object.values(given).flatMap((g) => Object.keys(g))])];
  for (const label of labels) {
    for (const item of items) {
      if (item === ITEMS.gold && label !== writerLabel) continue; // helper gold: judgeWrite's
      const d = (after[label]?.[item] ?? 0) - (before[label]?.[item] ?? 0);
      const w = want(label, item);
      const ok = d === w;
      out.push({
        id: `reward ${step.beat} ${item} ${label}`, label, kind: 'reward', ok, want: w, got: d,
        why: `${label === writerLabel ? 'the writer' : given[label] ? 'credited' : 'not the writer'}: ${item} ${d >= 0 ? '+' : ''}${d}, want ${w >= 0 ? '+' : ''}${w}`,
      });
    }
  }
  return out;
}
