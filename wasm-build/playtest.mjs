// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-159: the pure half of s995 (the agent-run playtest with mixed-progress parties). Kept out of
// the scenario so server/test/playtest.test.ts can pin it without a browser:
//   - the party layout (who is ahead, behind, never started, outside the faction) and the knobs
//     (PLAYTEST_PARTIES, PLAYTEST_SIZE, PLAYTEST_SEQUENTIAL, PLAYTEST_DOWNED, PLAYTEST_TIMEOUT_MIN);
//   - THE PARTY CREDIT RULES AS THE SERVER IMPLEMENTS THEM, restated: server/src/core/quests.ts
//     creditParty / creditGap / realStage / creditEligible, core/helperrewards.ts (helper gold,
//     mentor bonus, daily cap, revive gold), phase/partyphase.ts partyNear, core/movement.ts
//     cellsVisible, core/social.ts offerFollow / partyFollow (the member pays the leader's fare);
//     and the kill rule (worldstate.ts ActorDeath: every party member who sees the cell shares it);
//   - the GPU guard (a software renderer FAILS the run: the maintainer, 2026-11-28);
//   - what counts as an anomaly in a server log line or a client console line, and which of
//     them are hard (fail the run) or soft (listed as findings);
//   - the verdict and the report (report.json shape, report.html contact sheet).
// The scenario computes an expectation BEFORE each credited write from what it reads off the
// clients (journal, gold, cell), lets the game do the write, then judges what each member's own
// engine shows against the expectation. A rule changed on the server without this file changing
// fails the playtest by name, which is the point: the report says which rule disagreed.

import { candidates } from './mp-scenarios/_markpick.mjs';

// ---------------------------------------------------------------- the server's numbers
export const RULES = Object.freeze({
  HELPER_GOLD: 40, // core/helperrewards.ts
  MENTOR_BONUS_GOLD: 20,
  HELPER_DAILY_CAP: 600,
  REVIVE_GOLD: 20,
  REVIVE_CREDIT_MS: 10 * 60_000,
  MENTOR_MIN_LEVEL: 10, // core/chat.ts
  NOVICE_MAX_LEVEL: 5,
  PARTY_CREDIT_AFK_MS: 5 * 60_000, // core/quests.ts
});

// The two contracts, with what the scanner reads of them from Morrowind.esm (phase-quests.json; pinned
// field by field by playtest.test.ts). The scenario reads the live tables when it can (questRows) and
// uses these only as the fallback.
export const QUESTS = Object.freeze({
  fg_rathunt: { title: 'Fighters Guild: Exterminator', stages: [10, 50, 100, 105, 110], branches: [105, 110], byDeath: [110], chains: { 105: [110] },
    items: { 50: { key_drarayne_thelas: 1 } }, standing: { 100: { rep: { 'fighters guild': 5 } } }, done: 105, faction: 'fighters guild' },
  mg_bcshrooms: { title: 'Mages Guild: Four Types of Mushrooms', stages: [10, 100], branches: [100],
    items: { 100: { p_restore_health_c: 4 } }, standing: { 100: { rep: { 'mages guild': 5 } } }, done: 100, faction: 'mages guild' },
});

/** The fields of a phase-quests.json row the credit rule reads (creditRule, creditGives). */
export const CREDIT_FIELDS = Object.freeze(['stages', 'branches', 'choices', 'chains', 'alternatives', 'unwritten', 'endings', 'byDeath', 'dreams', 'body', 'journey', 'slips', 'roads', 'pick', 'clock', 'globals', 'items', 'found', 'standing', 'carried']);

/** `defs` (QUESTS, MQ_QUESTS) with the credit fields of the run's own tables, and what to say about it. */
export function questRows(defs, table, from = 'the tables') {
  const rows = {}, notes = [];
  for (const [q, def] of Object.entries(defs)) {
    const live = table?.[q];
    if (!Array.isArray(live?.stages) || live.stages.length === 0) {
      rows[q] = def;
      notes.push(`no row for ${q} in the run's phase tables (${from}): using ${JSON.stringify(def.stages)}`);
      continue;
    }
    rows[q] = { ...def };
    for (const f of CREDIT_FIELDS) {
      if (JSON.stringify(live[f]) !== JSON.stringify(def[f])) notes.push(`${q} ${f}: the tables say ${JSON.stringify(live[f])}, the restatement ${JSON.stringify(def[f])} (the tables are used)`);
      if (live[f] === undefined) delete rows[q][f]; else rows[q][f] = live[f];
    }
  }
  return { rows, notes };
}

/** The two parties. `roles` is the order members join beyond the leader (PLAYTEST_SIZE - 1 of them). */
export const PARTIES = Object.freeze([
  { id: 'p1', title: 'Fighters Guild party', faction: 'fighters guild', quest: 'fg_rathunt', roles: ['ahead', 'behind', 'fresh', 'outside'], coast: 'seyda-shore' },
  { id: 'p2', title: 'Mages Guild party', faction: 'mages guild', quest: 'mg_bcshrooms', roles: ['outside', 'fresh', 'ahead', 'behind'], coast: 'bitter-hill' },
]);

export const ROLE_TEXT = Object.freeze({
  lead: 'leads; joins the faction and plays the contract by real dialogue from the start',
  ahead: 'in the faction, contract already finished (ahead of the party)',
  behind: 'in the faction, contract taken, at its first stage (behind the party once the leader moves on)',
  fresh: 'in the faction, never started the contract',
  outside: 'outside the faction, never on the contract',
});

const intIn = (v, lo, hi, dflt) => {
  const n = Number(v);
  return v === undefined || v === '' || !Number.isFinite(n) ? dflt : Math.min(hi, Math.max(lo, Math.round(n)));
};
const on = (v, dflt) => (v === undefined || v === '' ? dflt : !/^(0|off|false|no)$/i.test(String(v)));

/** The knobs (all PLAYTEST_*; run-harness.sh passes every one into the container). */
export function readConfig(env = {}) {
  return {
    on: env.PLAYTEST_ON === '1',
    parties: intIn(env.PLAYTEST_PARTIES, 1, PARTIES.length, 2),
    size: intIn(env.PLAYTEST_SIZE, 2, 5, 3),
    sequential: on(env.PLAYTEST_SEQUENTIAL, false),
    downed: on(env.PLAYTEST_DOWNED, true),
    timeoutMin: intIn(env.PLAYTEST_TIMEOUT_MIN, 30, 600, 180),
    out: env.PLAYTEST_OUT || '',
  };
}

/** The server rules the playtest runs under: the shipped ones, written out, plus the downed
 *  feature (live has `downed = false`, OT3-406; the report says so) with a bleed-out long enough
 *  for a revive at any frame rate. */
export function playtestRules(cfg) {
  const lines = ['[rules]', 'partyCredit = "adjacent"', 'duels = true', 'reviveBy = "anyone"'];
  if (cfg.downed) lines.push('downed = true', 'bleedOutSec = [180, 120, 60]', 'downsWindowMin = 5', 'reviveHoldSec = 5', 'reviveRange = 150');
  return lines.join('\n') + '\n';
}

/** Members' starting state per role, on the party's quest. */
export function roleSetup(role, quest) {
  const q = QUESTS[quest];
  if (!q) throw new Error(`unknown quest ${quest}`);
  switch (role) {
    case 'lead': return { inFaction: false, stage: undefined };
    case 'ahead': return { inFaction: true, stage: q.done };
    case 'behind': return { inFaction: true, stage: q.stages[0] };
    case 'fresh': return { inFaction: true, stage: undefined };
    case 'outside': return { inFaction: false, stage: undefined };
    default: throw new Error(`unknown role ${role}`);
  }
}

/**
 * The layout: `parties` parties of `size` members. Member 0 leads; the rest take the party's
 * roles in order. Party 1 at size 3 is lead + ahead + behind; party 2 is lead + outside + fresh,
 * so the default run has every role of the ticket. Size 5 repeats nothing: a party has at most
 * one member per role. Each member also gets its jobs: who trades with the leader, who is downed
 * (by whom; the leader revives), who relogs mid-session.
 */
export function planParties({ parties = 2, size = 3 } = {}) {
  return PARTIES.slice(0, parties).map((p) => {
    const roles = ['lead', ...p.roles.slice(0, Math.max(1, size - 1))];
    const members = roles.map((role) => ({ label: `${p.id}-${role}`, role, ...roleSetup(role, p.quest) }));
    const n = members.length;
    return {
      ...p,
      members,
      jobs: {
        tradeWith: members[1].label,
        downed: members[1].label,
        striker: (members[2] ?? members[0]).label,
        reviver: members[0].label,
        relog: members[n - 1].label,
      },
    };
  });
}

// ---------------------------------------------------------------- cells
const parseExterior = (k) => {
  const m = /^(-?\d+),(-?\d+)$/.exec(String(k ?? ''));
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
};
/** core/movement.ts cellsVisible: the same cell, or exterior cells one apart (the 3x3). */
export function cellsVisible(a, b) {
  if (a === undefined || a === null || b === undefined || b === null || a === '' || b === '') return false;
  const ka = String(a).toLowerCase(), kb = String(b).toLowerCase();
  if (ka === kb) return true;
  const ea = parseExterior(ka), eb = parseExterior(kb);
  if (!ea || !eb) return false;
  return Math.abs(ea.x - eb.x) <= 1 && Math.abs(ea.y - eb.y) <= 1;
}

// ---------------------------------------------------------------- the credit ledger
/** What the server's HelperRewards remembers: paid stage keys, revive pairs, gold per day. */
export function createLedger() {
  return { paid: new Set(), revived: new Map(), daily: new Map() };
}

function payHelper(ledger, writer, helper, questId, idx) {
  const key = `${writer.label}>${helper.label}:${questId}:${idx}`;
  if (ledger.paid.has(key)) return { gold: 0, kind: 'helper-repeat' };
  let gold = RULES.HELPER_GOLD;
  const mentor = (helper.level ?? 1) >= RULES.MENTOR_MIN_LEVEL && (writer.level ?? 1) < RULES.NOVICE_MAX_LEVEL && helper.mentorOk !== false;
  if (mentor) gold += RULES.MENTOR_BONUS_GOLD;
  const day = ledger.daily.get(helper.label) ?? 0;
  if (day + gold > RULES.HELPER_DAILY_CAP) return { gold: 0, kind: 'helper-capped' };
  ledger.daily.set(helper.label, day + gold);
  ledger.paid.add(key);
  return { gold, kind: mentor ? 'helper-mentor' : 'helper' };
}

/**
 * What a write of `idx` is to a member of the party at `have` (below idx), the writer having stood at
 * `writerWas` (undefined: never on the quest). quests.ts creditParty and creditGap under `partyCredit =
 * "adjacent"`, restated from the quest's row of phase-quests.json:
 *   own     never handed on: the other answer of a Choice (094), an ending from an ending (093), a dream
 *           (108), a body stage (110), a journey (111), a stage that says the writer went wrong (1851), an ending past another answer's (473), a reward
 *           that differs by answer or character (504), an ending that needs a death a lower one does not (505),
 *           a stage of one side of the story for a member on neither or the other (1272: Raven Rock's ColonySide,
 *           `globals` = the member's own, 0 for one not named), a deadline each engine keeps by itself (1290, '*'),
 *           a writ's unseen death for the member who was seen (2371, by `quest`)
 *   gap     behind the writer with stages between that they have not played. A member who stood where the
 *           writer stood, or past it, skips nothing the writer did not (471); a stage nothing in the game
 *           writes (503) or the other arm of the same if/else (OT3-1463) is never between
 *   credit  moved to idx
 * Not here, and no playtest quest has one (playtest.test.ts): a day timer's stage (468) depends on the
 * scripts the member runs; a script's stage with no journal text (`unlisted`) counts as a stage between
 * only when it changes the world, which the row does not say.
 */
export function creditRule(row, have, idx, writerWas, globals = {}, quest = '') {
  if (/^mt_writ/i.test(quest) && (idx === 85 || idx === 90) && (have === 75 || have === 80)) return { kind: 'own', skipped: [] }; // finding 2371
  const has = (field, s) => (row[field] ?? []).includes(s);
  const together = (field, a, b) => (row[field] ?? []).some((g) => g.includes(a) && g.includes(b));
  const goesOn = (a, b) => {
    const seen = new Set(), todo = [a];
    while (todo.length) { const x = todo.pop(); if (seen.has(x)) continue; seen.add(x); for (const y of row.chains?.[x] ?? []) { if (y === b) return true; todo.push(y); } }
    return false;
  };
  // An ending that is a pick: one answer of a Choice, one that hinges on a death, or one of several values
  // the endings give a story global.
  const picked = (s) => {
    if (!has('branches', s)) return false;
    if (has('byDeath', s) || (row.choices ?? []).some((g) => g.includes(s))) return true;
    return Object.entries(row.globals?.[s]?.set ?? {}).some(([g, v]) => row.branches.some((o) => (row.globals?.[o]?.set?.[g] ?? v) !== v));
  };
  const own = (s) => has('dreams', s) || has('body', s) || has('journey', s) || has('pick', s) || picked(s);
  const offSide = Object.entries(row.globals?.[idx]?.side ?? {}).some(([g, may]) => !may.includes(globals[g] ?? 0));
  if (together('choices', have, idx) || offSide || row.clock?.[idx] === '*' || has('slips', idx) || own(idx) || (has('branches', have) && has('branches', idx) && !goesOn(have, idx))) return { kind: 'own', skipped: [] };
  const between = (row.stages ?? []).filter((s) => s > have && s < idx && !has('unwritten', s) && !together('alternatives', s, idx));
  const inStep = writerWas !== undefined && writerWas !== null && have >= writerWas;
  if (inStep && between.some((s) => together('endings', s, idx))) return { kind: 'own', skipped: [] };
  if (have !== writerWas && row.roads?.[have]?.includes(idx)) return { kind: 'own', skipped: [] }; // finding 1856
  const skipped = inStep ? between.filter(own) : between;
  return { kind: skipped.length ? 'gap' : 'credit', skipped };
}

/** What a credited stage brings besides the journal: the line's items (never gold, 095; but the money of an errand that is only carried, 2685, to
 *  whoever has not had it), the faction it
 *  joins (088) and its reputation, for a member or not (086, 1801). `factions`: the member's own. An item whose carrier
 *  the line takes away (finding 1601) comes too, unless the member has it: for one who has it, take it out of `items`. */
export function creditGives(row, idx, factions = []) {
  const st = row.standing?.[idx] ?? {};
  return {
    items: { ...Object.fromEntries((row.found?.[idx] ?? []).map((id) => [id, 1])),
      ...Object.fromEntries(Object.entries(row.items?.[idx] ?? {}).filter(([id, n]) => id !== 'gold_001' && n <= 100)), // the server's bounds (effectcheck.ts)
      ...(row.carried?.give?.[idx] ? { gold_001: row.carried.give[idx] } : {}) },
    join: (st.join ?? []).filter((f) => !factions.includes(f)),
    rep: { ...(st.rep ?? {}) },
  };
}

/**
 * What one journal write does to each party member (quests.ts creditParty). `row`: the quest's row
 * (questRows). `writer` and each of `members`: { label, cell, stage (the member's own journal index on
 * `quest` before the write, undefined = never on it), factions?, level?, inWorld?, present? }. Mutates
 * `ledger` the way the server's HelperRewards does.
 * Returns one row per member: { label, kind, stageBefore, stageAfter, gold, told, gives?, why }.
 *   kind: writer | credit (journal moved to idx, no gold, `gives` with it: creditGives) | gap (behind
 *   the writer with skipped stages: not moved, paid as a helper, told to catch up) | own (the stage is
 *   each character's own: not moved, paid, not told) | helper* (not on the quest, or at/past the stage:
 *   paid) | absent (not co-present, not in the world, or away from the keyboard: nothing) |
 *   unreal (a stage the quest does not have: nobody gets anything).
 */
export function expectWrite({ quest, idx, row = QUESTS[quest] ?? {}, writer, members, ledger }) {
  const { stages } = row;
  const rows = [{ label: writer.label, kind: 'writer', stageBefore: writer.stage, stageAfter: idx, gold: null, told: false, why: 'the writer' }];
  const others = members.filter((m) => m.label !== writer.label);
  if (others.length > 0 && Array.isArray(stages) && stages.length > 0 && !stages.includes(idx)) {
    for (const m of others) rows.push({ label: m.label, kind: 'unreal', stageBefore: m.stage, stageAfter: m.stage, gold: 0, told: false, why: `${quest} has no stage ${idx}: credited to nobody (quest.party_credit_unreal)` });
    return rows;
  }
  for (const m of others) {
    const base = { label: m.label, stageBefore: m.stage, stageAfter: m.stage, gold: 0, told: false };
    if (m.inWorld === false) { rows.push({ ...base, kind: 'absent', why: 'not in the world' }); continue; }
    if (!cellsVisible(writer.cell, m.cell)) { rows.push({ ...base, kind: 'absent', why: `not co-present (${m.cell} vs the writer's ${writer.cell})` }); continue; }
    if (m.present === false) { rows.push({ ...base, kind: 'absent', why: 'away from the keyboard (no input for 5 min)' }); continue; }
    if (m.stage === undefined || m.stage === null || m.stage >= idx) {
      const p = payHelper(ledger, writer, m, quest, idx);
      rows.push({ ...base, kind: p.kind, gold: p.gold, why: m.stage === undefined || m.stage === null ? 'not on the quest: a helper' : `at ${m.stage}, at or past ${idx}: a helper` });
      continue;
    }
    const { kind, skipped } = creditRule(row, m.stage, idx, writer.stage, {}, quest);
    if (kind !== 'credit') {
      const p = payHelper(ledger, writer, m, quest, idx);
      const why = kind === 'gap' ? `behind the writer at ${m.stage}, would skip ${skipped.join(', ')}: not moved, paid, told to catch up`
        : `at ${m.stage}, and ${idx} is each character's own to reach: not moved, paid, not told`;
      rows.push({ ...base, kind, gold: p.gold, told: kind === 'gap', why });
      continue;
    }
    rows.push({ ...base, kind: 'credit', stageAfter: idx, gives: creditGives(row, idx, m.factions), why: `at ${m.stage}, in step with the writer (at ${writer.stage ?? 'none'}): credited ${idx}` });
  }
  return rows;
}

/** Each row against what the member's own engine shows: { [label]: { stage, goldDelta, told } }.
 *  Returns check rows { id, label, ok, want, got, why }. The writer is judged on the stage only. */
export function judgeWrite(quest, idx, rows, observed) {
  const out = [];
  for (const r of rows) {
    const o = observed[r.label];
    const id = `credit ${quest}@${idx} ${r.label}`;
    if (!o) { out.push({ id, label: r.label, kind: r.kind, ok: false, want: r, got: null, why: 'no reading of this member' }); continue; }
    const stageOk = (o.stage ?? null) === (r.stageAfter ?? null);
    const goldOk = r.gold === null || o.goldDelta === r.gold;
    const toldOk = r.told === (o.told === true);
    const bits = [];
    if (!stageOk) bits.push(`journal ${o.stage ?? 'none'}, want ${r.stageAfter ?? 'none'}`);
    if (!goldOk) bits.push(`gold ${o.goldDelta >= 0 ? '+' : ''}${o.goldDelta}, want +${r.gold}`);
    if (!toldOk) bits.push(r.told ? 'not told to catch up (the server line in chat)' : 'told to catch up (the server line in chat), and is not behind');
    out.push({
      id, label: r.label, kind: r.kind, ok: stageOk && goldOk && toldOk,
      want: { stage: r.stageAfter ?? null, gold: r.gold, told: r.told }, got: { stage: o.stage ?? null, gold: o.goldDelta, told: !!o.told },
      why: bits.length ? `${r.kind} (${r.why}): ${bits.join('; ')}` : `${r.kind}: ${r.why}`,
    });
  }
  return out;
}

/** The kill rule: the killer and every PARTY member in a cell visible from the kill get their own
 *  tally +1; anyone of the party further away gets nothing. A witness outside the party depends
 *  on [sharing] killEffectCheck (observe counts it), so it is listed (delta null) and not judged. */
export function expectKill({ killer, killCell, party, clients }) {
  return clients.map((c) => {
    if (c.label === killer) return { label: c.label, delta: 1, why: 'the killer' };
    const near = cellsVisible(killCell, c.cell);
    const mine = party.includes(c.label);
    if (mine && near) return { label: c.label, delta: 1, why: `a party member in ${c.cell}, which sees ${killCell}` };
    if (!near) return { label: c.label, delta: 0, why: `in ${c.cell}, which does not see ${killCell}` };
    return { label: c.label, delta: null, why: `outside the party in ${c.cell}, beside the kill: killEffectCheck decides (not judged)` };
  });
}
export function judgeKill(what, rows, observed) {
  return rows.filter((r) => r.delta !== null).map((r) => {
    const got = observed[r.label];
    const ok = got === r.delta;
    return { id: `kill ${what} ${r.label}`, label: r.label, kind: 'kill', ok, want: r.delta, got: got ?? null, why: `${r.why}: tally +${got ?? '?'}, want +${r.delta}` };
  });
}

/** p2's wild fight: WHICH creature (OT3-159, the 2026-11-28 run). netObjects (net id -> record)
 *  spans every cell the relay streams, the neighbours too, while the actor probe -- what the fight
 *  aims at (probeOf) and what says it died (deadExpr) -- is the player's OWN cell, one row per
 *  record. The beat took the first net id every member agreed on: a mudcrab of -2,-8 / -3,-8 with
 *  no row in -2,-7, so swingUntil had no target for its whole 240 s (0 swings, 0 snaps) and the
 *  hitn: fallback killed six mudcrabs of the next cells (the hook takes the nearest of the record
 *  anywhere in the grid) while the probe never showed one dead -- and the kwama forager standing
 *  in -2,-7 bit the leader all along. The mark is a living netted creature of the LEADER'S probe
 *  (_markpick.mjs: unique record first, else the body pinned by its engine id), of a record every
 *  member's relay names, never a slaughterfish (it cannot be reached on land). Returns
 *  { rec, id, n, d } or null. */
export function pickWildMark(netsByMember, probe, me, { skip = /slaughterfish/i } = {}) {
  const lists = (netsByMember || []).map((n) => new Set(Object.values(n || {})));
  if (!lists.length) return null;
  const c = candidates(netsByMember[0], probe, me).find((x) => !skip.test(x.rec) && lists.every((l) => l.has(x.rec)));
  return c ? { rec: c.rec, id: c.row.id, n: c.row.n ?? 1, d: c.d } : null;
}

/** EVERY CLIENT READ ANSWERS IN TIME, OR IS LEFT OUT (OT3-159, s995 on 833e1eaf). A kill is judged
 *  on every client of both parties, and p2-fresh's tab was closed for its relog when p1's second
 *  cave rat died: a CDP evaluate on a closed tab is never answered (the harness gives up after
 *  300 s), so the tally reads stood still for five minutes while the third rat downed the whole
 *  of p1 -- the leader too -- in the storage. Reads run side by side, each capped at `ms`; a
 *  label whose read did not answer (or threw) is in `missed`, never given a made-up value.
 *  Returns { got: { label: value }, missed: [label] }. */
export async function readEach(labels, read, ms) {
  const MISS = Symbol('miss');
  const got = {}, missed = [];
  const capped = (p) => new Promise((resolve) => {
    const t = setTimeout(() => resolve(MISS), ms);
    Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(MISS); });
  });
  const vals = await Promise.all(labels.map((label) => capped(Promise.resolve().then(() => read(label)))));
  labels.forEach((label, i) => { if (vals[i] === MISS) missed.push(label); else got[label] = vals[i]; });
  return { got, missed };
}

/** THE NEXT DOWN IS A DOWN, NOT A STRAIGHT RESPAWN (core/downed.ts onDeath: `downs` downs inside
 *  `windowMs` exhaust it). `downsAt` = the times of this character's downed.down lines. Returns
 *  the ms to wait until one more down is allowed (0: now). After a failed beat, s995's third rat
 *  had downed p1-ahead twice in five minutes when the duel downed it a third time (bleed 60 s). */
export function downsWait(downsAt, now, { downs = 3, windowMs = 5 * 60_000 } = {}) {
  const inWindow = downsAt.filter((t) => now - t < windowMs).sort((a, b) => a - b);
  if (inWindow.length < downs) return 0;
  return inWindow[inWindow.length - downs] + windowMs - now;
}

/** WHO A BEAT LEFT DOWN (OT3-159, playtest 5 on 644b6c49). `readings` = the beat's end readings
 *  by label ({ downed }, or { error } for a member that could not be read). A beat can pass with a
 *  member down: the third rat downed p1-behind in Drarayne's storage (16:01:58, downed.down #4,
 *  bleed 180 s), the leader's hand-in passed, and the rats reading said `downed: true` -- but only a
 *  FAILED beat marked the party for a regroup, so the downed beat's duel ran with p1-behind as the
 *  striker still down: its blow was dropped ("combat.dropped ... attacker is downed", 16:02:36.654)
 *  and p1-ahead was never downed (the 60 s "A is DOWNED" timeout). */
export function leftDown(readings) {
  return Object.entries(readings ?? {}).filter(([, r]) => !!r && r.downed === true).map(([label]) => label);
}

/** WHY THE PARTY REGROUPS before a beat (waits for everyone to stand, back into its hall), or null
 *  when it need not. `failed` = the beat that ran and failed (P.dirty) or null; `downNow` = the
 *  members down right now. Either one is reason enough: a down left by a beat that passed is as
 *  much in the way of a duel, a trade or a hold as one left by a failure. */
export function regroupWhy(failed, downNow = []) {
  const down = (downNow ?? []).filter(Boolean);
  if (!failed && !down.length) return null;
  if (failed && !down.length) return `after the failed ${failed} beat`;
  const who = `${down.join(', ')} ${down.length > 1 ? 'are' : 'is'} down`;
  return failed ? `after the failed ${failed} beat (${who})` : `${who} (left down by an earlier beat)`;
}

/** A completed hold revive pays the reviver once per pair per 10 min, under the same daily cap. */
export function expectRevive(ledger, reviver, rescued, now) {
  const key = `${reviver}>${rescued}`;
  const last = ledger.revived.get(key);
  if (last !== undefined && now - last < RULES.REVIVE_CREDIT_MS) return 0;
  const day = ledger.daily.get(reviver) ?? 0;
  if (day + RULES.REVIVE_GOLD > RULES.HELPER_DAILY_CAP) return 0;
  ledger.daily.set(reviver, day + RULES.REVIVE_GOLD);
  ledger.revived.set(key, now);
  return RULES.REVIVE_GOLD;
}

/** core/social.ts: a member standing in (or beside) the departure cell is offered the trip and,
 *  saying yes, pays the leader's fare out of their own purse. */
export function judgeFares(leaderFare, paid) {
  return Object.entries(paid).map(([label, p]) => ({
    id: `fare ${label}`, label, kind: 'fare', ok: p === leaderFare, want: leaderFare, got: p,
    why: p === leaderFare ? `paid the leader's fare ${leaderFare}` : `paid ${p}, the leader paid ${leaderFare}`,
  }));
}

// ---------------------------------------------------------------- the GPU guard
const SOFTWARE = /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render driver|microsoft basic|fallback|subzero/i;
/** A client's WebGL renderer string: ok only when it names a hardware GPU. Empty = unknown = not ok
 *  (nothing proves the frames came from the GPU). */
export function rendererVerdict(renderer) {
  const r = String(renderer ?? '').trim();
  if (!r) return { ok: false, why: 'no renderer string (WEBGL_debug_renderer_info unreadable and no "[gl] renderer:" line)' };
  if (SOFTWARE.test(r)) return { ok: false, why: `a software renderer: ${r}` };
  return { ok: true, why: r };
}
/** The harness container's Chrome mode (run-harness.sh SMOKE_GL): a GPU mode or nothing. */
export function gpuModeVerdict(smokeGl) {
  const m = String(smokeGl ?? '');
  if (/^(angle-gpu|webgpu-gpu)$/.test(m)) return { ok: true, why: m };
  return { ok: false, why: `SMOKE_GL=${m || '(unset)'}: the harness found no GPU (run with HARNESS_GPU=intel, which refuses to start without /dev/dri/renderD128)` };
}

// ---------------------------------------------------------------- log lines
// A server line is one JSON object (server/src/log.ts: ts, level, event, fields).
const KICK_CODES = new Set(['KICKED', 'BANNED', 'RATE', 'BACKLOG', 'AUTH_FAILED', 'BAD_PROTO', 'BAD_CONTENT', 'BAD_ENGINE', 'SERVER_FULL', 'TEST_BUILD']);
const REGISTER_EXISTS = /^account already exists$/;
/** Lines that look like anomalies and are expected in this session, each with why. */
export const EXPECTED = [
  { event: 'quest.party_credit_gap', why: 'a member with a gap: judged by the credit checks, not here' },
  { event: 'quest.journal_regress_replay', why: 'a relog replays the journal' },
  { event: 'quest.journal_regress_blocked', why: 'a lagging echo of an older stage' },
  { event: 'trade.refused', when: (e) => /^(busy|cooldown)/.test(String(e.why ?? e.reason ?? '')), why: 'the trade ask hit a window or the 10 s cooldown; the helper asks again' },
  { event: 'combat.dropped', when: (e) => /downed or protected|no consent/.test(String(e.why ?? '')), why: 'a blow on a downed, protected or not-dueling player' },
  { event: 'world.merchant_gold_refused', when: (e) => String(e.why ?? '') === 'not_talking', why: 'a service window opened without a conversation' },
  { event: 'conn.disconnect', when: (e) => /^(SUPERSEDED|SHUTDOWN|REDIRECT)$/.test(String(e.code ?? '')), why: 'a relog or the end of the run' },
  { event: 'pvp.duel_refused', why: 'a duel asked twice (both sides ask)' },
  // OT3-159 (the 2026-11-28 run's two "hard kicks"): a relog on a fresh browser has no resume
  // token, so the harness client (?mpauto=1, a fixed password) climbs net.lua's PASSWORD ladder
  // from its first rung: SessionRegister, refused "account already exists" (PROTOCOL.md has no
  // in-band reply: AUTH_FAILED + close), then SessionLoginRequest on a new socket, which joins
  // (player.join_world ~1 s later). A real player never registers: SSO signs in by ticket or
  // resume, and a public address is refused password auth before the account is even looked up
  // (connection.ts refusePasswordAuth). The relog beat's own checks judge whether the login
  // that follows worked.
  { event: 'conn.disconnect', when: (e) => String(e.code ?? '') === 'AUTH_FAILED' && REGISTER_EXISTS.test(String(e.detail ?? '')), why: 'the harness password ladder on a relog: register refused (the account exists), then login' },
  { event: 'conn.auth_failed', when: (e) => String(e.op ?? '') === 'register' && REGISTER_EXISTS.test(String(e.detail ?? '')), why: 'the harness password ladder on a relog: register refused (the account exists), then login' },
];
const HARD_EVENT = /(_refused|\.refused|_rejected|denied|implausible|^quest\.dropped$|party_credit_unreal|_kick$|\.kick$)/;
const SOFT_EVENT = /(anomal|_flood$|dropped|_corrected$|corrected|regress|_gap$|timeout|stale)/;
const RUBBER_EVENT = /^conn\.(move_refused|move_implausible|cell_change_refused)$/;

/** { cls: kick|error|refusal|anomaly|rubber|warn, hard, why } or null (an ordinary line). */
export function classifyServer(e) {
  if (!e || typeof e !== 'object' || typeof e.event !== 'string') return null;
  const ev = e.event;
  if (e.level === 'debug') return null;
  // The expected list first: a kick code can be expected (the relog's register rung, above).
  const exp = EXPECTED.find((x) => x.event === ev && (!x.when || x.when(e)));
  if (exp) return { cls: 'expected', hard: false, why: exp.why };
  if (ev === 'conn.disconnect') {
    const code = String(e.code ?? '');
    if (KICK_CODES.has(code)) return { cls: 'kick', hard: true, why: `disconnected by the server: ${code} ${e.detail ?? ''}`.trim() };
  }
  if (ev === 'conn.afk_kick') return { cls: 'kick', hard: true, why: 'kicked for being idle' };
  if (RUBBER_EVENT.test(ev)) return { cls: 'rubber', hard: false, why: 'the server refused or corrected a move (rubber-band)' };
  if (e.level === 'error') return { cls: 'error', hard: true, why: 'an error-level server line' };
  if (HARD_EVENT.test(ev)) return { cls: /refus|reject|denied/.test(ev) ? 'refusal' : 'anomaly', hard: true, why: 'a refusal or an implausible claim' };
  if (SOFT_EVENT.test(ev)) return { cls: 'anomaly', hard: false, why: 'dropped / corrected / flood' };
  if (e.level === 'warn') return { cls: 'warn', hard: false, why: 'a warn-level server line' };
  return null;
}

/** A client console line: Lua and JS errors are hard; a rubber band or a self snap is soft; a land
 *  read that failed (OT3-811) is hard. */
export function classifyClient(line) {
  const l = String(line ?? '');
  if (l.includes('Lua error') || /\[mp\] (onUpdate tick|onFrame step|handler|entry) \S+ failed: /.test(l)) return { cls: 'lua', hard: true, why: 'a Lua error' };
  if (l.startsWith('EXC:') || l.includes('[pump] frame threw')) return { cls: 'js', hard: true, why: 'an uncaught page exception' };
  if (/\[terrain\] land .* not read/.test(l)) return { cls: 'terrain', hard: true, why: 'a land record was not read (OT3-811: the cell draws no land)' };
  if (/\[mp\] rubber: /.test(l)) return { cls: 'rubber', hard: false, why: 'the client was pulled toward its avatar' };
  if (/\[mp\] SELF SNAP /.test(l)) return { cls: 'rubber', hard: false, why: 'the client was snapped to its avatar' };
  return null;
}

/** OT3-811 at a coast: the client's [terrain] lines since boot. `land` must be on (the last on/off
 *  line says on) and no land read may have failed. No on/off line at all is soft (an engine that
 *  predates the line, or one that does not print Info). */
export function terrainVerdict(lines) {
  const ls = (lines ?? []).map(String);
  const notRead = ls.filter((l) => /\[terrain\] land .* not read/.test(l));
  const onOff = ls.filter((l) => /\[terrain\] (on|off)\b/.test(l));
  const last = onOff.at(-1) ?? null;
  const state = last ? (/\[terrain\] on\b/.test(last) ? 'on' : 'off') : null;
  return {
    ok: notRead.length === 0 && state !== 'off',
    soft: state === null ? 'no "[terrain] on" line in the console (the engine predates OT3-811 or does not print it)' : null,
    state, notRead, last,
  };
}

/** A frame is a drawn scene (s65/s988's test): many colours, none dominating, not black or white. */
export function sceneVerdict(f) {
  if (!f) return { ok: false, why: 'no frame' };
  const ok = f.colours > 200 && f.dominant < 0.5 && f.meanLum > 8 && f.meanLum < 245;
  return { ok, why: `${f.colours} colours, ${Math.round(f.dominant * 100)}% rgb(${(f.dominantRgb ?? []).join(',')}), mean luminance ${Math.round(f.meanLum)}` };
}

/** Which member labels a line names (a log line carries the display name, `<label>-<runId>`). */
export function namesIn(text, labels, runId) {
  const s = String(text ?? '').toLowerCase();
  return labels.filter((l) => s.includes(`${l}-${runId}`.toLowerCase()));
}

/** A globals delta for the beat line: only what changed since the last beat, at most `max` keys. */
export function globalsDelta(before, after, max = 40) {
  const out = {};
  let n = 0;
  for (const [k, v] of Object.entries(after ?? {})) {
    if ((before ?? {})[k] === v) continue;
    if (n++ >= max) { out['…'] = `${Object.keys(after).length} globals, more changed`; break; }
    out[k] = v;
  }
  return out;
}
export function invDelta(before, after) {
  const out = {};
  for (const k of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
    const d = (after?.[k] ?? 0) - (before?.[k] ?? 0);
    if (d !== 0) out[k] = d;
  }
  return out;
}

// ---------------------------------------------------------------- verdict and report
/** PASS only if every check holds, nobody was blocked or kicked, no hard anomaly appeared and
 *  every client rendered on a GPU. Soft findings never fail; they are listed either way. */
export function verdict(report) {
  const reasons = [];
  for (const [label, r] of Object.entries(report.renderers ?? {})) if (!r.ok) reasons.push(`renderer ${label}: ${r.why}`);
  if (report.gpu && !report.gpu.ok) reasons.push(`gpu: ${report.gpu.why}`);
  for (const c of report.checks ?? []) if (!c.ok) reasons.push(`check ${c.id}: ${c.why}`);
  for (const b of report.blocks ?? []) reasons.push(`blocked ${b.party ?? "session"}/${b.beat} ${b.who}: ${b.why}`);
  for (const a of report.anomalies ?? []) if (a.hard) reasons.push(`${a.cls} ${a.party ?? 'world'} ${a.who ?? ''}: ${a.text}`.replace(/\s+/g, ' '));
  if ((report.checks ?? []).length === 0 && !reasons.length) reasons.push('no check ran');
  return { pass: reasons.length === 0, reasons };
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cut = (s, n = 400) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}…` : t; };

/** report.html: per party, a contact sheet (a row per beat, a column per member: the screenshot and
 *  the member's stage, gold, cell and state), then every check, anomaly, block and soft finding,
 *  and the renderer of every client. `report` is report.json. */
export function reportHtml(report) {
  const v = report.verdict ?? verdict(report);
  // s996 (OT3-159) shares this report: its own scenario id and title, several quests per party
  // (p.quests) and its own role texts (m.text). s995's report is unchanged.
  const sid = esc(report.scenario ?? 's995');
  let h = `<!doctype html><meta charset="utf-8"><title>${sid} playtest</title>`
    + '<style>body{font:13px system-ui,sans-serif;background:#111;color:#ddd;margin:16px}table{border-collapse:collapse;margin-bottom:24px}'
    + 'td,th{border:1px solid #333;padding:4px;vertical-align:top;text-align:left}img{width:300px;display:block}a{color:#9cf}'
    + '.bad{color:#f88}.ok{color:#8f8}.soft{color:#fd8}small{color:#aaa}</style>'
    + `<h1>${esc(report.title ?? 's995 agent playtest (OT3-159)')} <span class="${v.pass ? 'ok' : 'bad'}">${v.pass ? 'PASS' : 'FAIL'}</span></h1>`
    + `<p>run ${esc(report.runId)}; ${esc(report.startedAt)} to ${esc(report.finishedAt)}; ${esc(report.config?.parties)} parties of ${esc(report.config?.size)}`
    + `${report.config?.sequential ? ', one party after the other' : ', both parties at once'}; rules: <code>${esc(report.rules)}</code></p>`;
  if (!v.pass) h += `<h2 class="bad">Why it failed (${v.reasons.length})</h2><ul>${v.reasons.slice(0, 200).map((r) => `<li>${esc(cut(r, 600))}</li>`).join('')}</ul>`;
  h += '<h2>Renderers</h2><table><tr><th>client</th><th>WebGL renderer</th><th></th></tr>';
  for (const [label, r] of Object.entries(report.renderers ?? {})) h += `<tr><td>${esc(label)}</td><td>${esc(r.renderer)}</td><td class="${r.ok ? 'ok' : 'bad'}">${r.ok ? 'GPU' : esc(r.why)}</td></tr>`;
  h += '</table>';
  for (const p of report.layout ?? []) {
    const qs = Array.isArray(p.quests) && p.quests.length ? p.quests : [p.quest];
    h += `<h2>${esc(p.id)}: ${esc(p.title)} (${esc(qs.join(', '))})</h2><p>${p.members.map((m) => `<b>${esc(m.label)}</b> ${esc(m.text ?? ROLE_TEXT[m.role] ?? m.role)}`).join('<br>')}</p>`;
    h += `<table><tr><th>beat</th>${p.members.map((m) => `<th>${esc(m.label)}</th>`).join('')}</tr>`;
    for (const b of (report.beats ?? []).filter((x) => x.party === p.id)) {
      const mark = b.ok ? '' : ' class="bad"';
      h += `<tr><th${mark}>${esc(b.beat)}<br><small>${Math.round((b.ms ?? 0) / 1000)} s${b.ok ? '' : ' FAILED'}</small></th>`;
      for (const m of p.members) {
        const s = b.members?.[m.label];
        if (!s) { h += '<td><small>no reading</small></td>'; continue; }
        const stageOf = (q) => (s.journal ? Object.entries(s.journal).filter(([k]) => k.toLowerCase() === q).map(([, x]) => x)[0] : undefined);
        h += `<td>${s.shot ? `<a href="${esc(s.shot)}"><img src="${esc(s.shot)}" loading="lazy"></a>` : '<small>no screenshot</small>'}`
          + `<small>${esc(s.cell)} · ${qs.map((q) => `${esc(q)} ${esc(stageOf(q) ?? '-')}`).join(' · ')} · gold ${esc(s.gold)}${(s.factions ?? []).length ? ` · ${esc(s.factions.join(', '))}` : ''}${s.busy && s.busy !== 'none' ? ` · ${esc(s.busy)}` : ''}${s.downed ? ' · DOWNED' : ''}`
          + `${Object.keys(s.invDelta ?? {}).length ? `<br>inv ${esc(JSON.stringify(s.invDelta))}` : ''}`
          + `${(s.lines ?? []).length ? `<br><span class="soft">${s.lines.length} line(s)</span>` : ''}</small></td>`;
      }
      h += '</tr>';
    }
    h += '</table>';
  }
  if ((report.coast ?? []).length) {
    h += '<h2>Coast stops (OT3-811: the land must be drawn)</h2><table><tr><th>member</th><th>view</th><th>frame</th></tr>';
    for (const c of report.coast) {
      h += `<tr><td>${esc(c.member)}<br><small>${esc(c.cell)}</small></td><td>${esc(c.view)}</td><td><a href="${esc(c.file)}"><img src="${esc(c.file)}" loading="lazy"></a>`
        + `<small>${esc(c.colours)} colours, mean lum ${Math.round(Number(c.meanLum) || 0)}, band lum ${Math.round(Number(c.bandLum) || 0)}</small></td></tr>`;
    }
    h += '</table>';
  }
  const table = (title, rows, cols) => {
    let t = `<h2>${esc(title)} (${rows.length})</h2>`;
    if (!rows.length) return t + '<p><small>none</small></p>';
    t += `<table><tr>${cols.map(([c]) => `<th>${esc(c)}</th>`).join('')}</tr>`;
    for (const r of rows) t += `<tr>${cols.map(([, f]) => `<td>${f(r)}</td>`).join('')}</tr>`;
    return t + '</table>';
  };
  h += table('Checks', report.checks ?? [], [
    ['', (c) => `<span class="${c.ok ? 'ok' : 'bad'}">${c.ok ? 'ok' : 'FAIL'}</span>`],
    ['party / beat', (c) => esc(`${c.party ?? ''} ${c.beat ?? ''}`)], ['check', (c) => esc(c.id)], ['why', (c) => esc(cut(c.why))]]);
  h += table('Blocks', report.blocks ?? [], [['party / beat', (b) => esc(`${b.party} ${b.beat}`)], ['who', (b) => esc(b.who)], ['why', (b) => esc(cut(b.why, 900))]]);
  h += table('Anomaly lines', report.anomalies ?? [], [
    ['', (a) => `<span class="${a.hard ? 'bad' : 'soft'}">${a.hard ? 'HARD' : 'soft'} ${esc(a.cls)}</span>`],
    ['party / who', (a) => esc(`${a.party ?? 'world'} ${a.who ?? ''}`)], ['source', (a) => esc(a.source)], ['line', (a) => `<code>${esc(cut(a.text, 500))}</code><br><small>${esc(a.why)}</small>`]]);
  h += table('Soft findings', report.soft ?? [], [['party / beat', (s) => esc(`${s.party ?? ''} ${s.beat ?? ''}`)], ['kind', (s) => esc(s.kind)], ['what', (s) => esc(cut(s.text, 900))]]);
  return h + '\n';
}

/** Soft budgets per beat (a slower beat is a finding, never a failure). */
export const BEAT_BUDGET_MS = Object.freeze({ boot: 12 * 60_000, fight: 15 * 60_000, rats: 20 * 60_000, strider: 8 * 60_000, default: 6 * 60_000 });
export const budgetOf = (beat) => BEAT_BUDGET_MS[beat] ?? BEAT_BUDGET_MS[String(beat).split('-')[0]] ?? BEAT_BUDGET_MS.default;
