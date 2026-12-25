// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1906: s1751-s1755 play the guild and clan steps the quest audit found most in need of a run (docs/quest-audit/
// guilds.md). A run costs a bake and an hour of two browsers, so this pins without a browser: each scenario imports, has
// its JOURNEY.md row, and on the retail masters every speaker, topic, INFO, choice, target and levelled list it relies
// on is what the game has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const skip = existsSync(join(DIR, '_guildline.mjs')) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Bloodmoon.esm')));
const retail = skip || (MW ? false : 'no retail masters under play/mwdata');
const FILES = { s1751: 's1751-clan-war-count-and-cattle.mjs', s1752: 's1752-second-brother-waits-over-a-logout.mjs',
  s1753: 's1753-dark-brotherhood-line-to-its-end.mjs', s1754: 's1754-fighters-two-escorts.mjs', s1755: 's1755-two-clan-duels.mjs' };

type Seam = { k: string; npc?: string; cell?: string; pos?: number[] };
type Step = { act: string; quest: string; stage?: number; npc?: string; topic?: string | null; expectInfo?: string; cell?: string; script?: string; choices?: unknown[]; seams?: Seam[] };
type Info = { id: string; actor?: string; result?: string; conds?: { type: string; fn: string; name: string; value: number }[] };
type Rec = { type: string; subs: [string, Buffer][] };
const load = async <T>(id: keyof typeof FILES): Promise<T> => await import(join(DIR, FILES[id])) as T;

const data = retail ? undefined : (async () => {
  const at = async (f: string) => await import(join(import.meta.dirname, '..', 'tools', f)) as Record<string, (...a: unknown[]) => unknown>;
  const [sq, qp, er, ca] = await Promise.all(['scan-quests.mjs', 'quest-plans.mjs', 'esm-reader.mjs', 'content-args.mjs'].map(at));
  const files = ca!['defaultContentList']!(MW) as string[];
  const db = sq!['load']!(files) as { scripts: Map<string, string>; dials: Map<string, { id: string; infos: Map<string, Info> }>; placed: Map<string, { id: string; cell: string; pos: number[] }> };
  const plans = (qp!['buildPlans']!(files, { quests: /^(mt_db_|mt_s_fleetness|mt_s_sublime|fg_telasero|fg_vas)/i }) as { plans: { id: string; steps: Step[] }[] }).plans;
  const zstr = er!['zstr'] as unknown as (b: Buffer) => string;
  const lists = new Map<string, string[]>(), scriptOf = new Map<string, string>();
  for (const f of files) for (const r of er!['readRecords']!(f) as Iterable<Rec>) {
    if (r.type !== 'LEVC' && r.type !== 'NPC_') continue;
    const id = zstr(r.subs.find(([k]) => k === 'NAME')![1]).toLowerCase();
    if (r.type === 'LEVC') lists.set(id, r.subs.filter(([k]) => k === 'CNAM').map(([, v]) => zstr(v).toLowerCase()));
    else { const s = r.subs.find(([k]) => k === 'SCRI'); if (s) scriptOf.set(id, zstr(s[1]).toLowerCase()); }
  }
  /** The INFO `id` under topic `topic`. */
  const info = (topic: string, id: string): Info | undefined => {
    for (const d of db.dials.values()) if (d.id.toLowerCase() === topic) for (const [k, i] of d.infos) if (String(i.id ?? k) === id || k === id) return i;
    return undefined;
  };
  return { db, plans, lists, scriptOf, info, placed: [...db.placed.values()] };
})();

test('OT3-1906: s1751-s1755 import, have unique ids and a JOURNEY.md row each', { skip }, async () => {
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), all = readdirSync(DIR);
  for (const [id, f] of Object.entries(FILES)) {
    assert.deepEqual(all.filter((x) => x.startsWith(`${id}-`)), [f], `${id} is unique`);
    assert.match(journey, new RegExp(`^\\| ${id} \\| ${f.replace(/\./g, '\\.')} \\|`, 'm'), `${id} has a row`);
    const m = await load<{ default: unknown; managedPeer: boolean }>(id as keyof typeof FILES);
    assert.equal(typeof m.default, 'function', id);
    assert.equal(m.managedPeer, true, id);
  }
});

test('OT3-1906: every step of s1753 and s1754 is the generated plan\'s', { skip: retail }, async () => {
  const { plans, placed } = (await data)!;
  // Not the plan's: the kill road of MT_DB_Carecalmo (checked below), and what a script or the scenario moves.
  const own = (s: Step) => s.act !== 'talk' || (s.quest === 'mt_db_carecalmo' && s.stage === 100);
  for (const id of ['s1753', 's1754'] as const) {
    const m = await load<{ STEPS: Step[]; CELLS: Record<string, { name: string }>; WATCH: string[]; KILLS: Record<string, string> }>(id);
    for (const s of m.STEPS) {
      const at = `${id}: ${s.quest} ${s.stage ?? s.act}`;
      assert.ok(m.WATCH.includes(s.quest), `${at} is watched`);
      if (s.cell) assert.ok(m.CELLS[s.cell]?.name, `${at}: no CELLS entry for "${s.cell}"`);
      for (const d of (s.seams ?? []).filter((x) => x.k === 'dead')) {
        assert.ok(m.CELLS[d.cell!], `${at}: no CELLS entry for "${d.cell}"`);
        assert.ok(m.KILLS[d.npc!], `${at}: ${d.npc} has no kind of kill`);
        assert.ok(placed.some((p) => p.id === d.npc && p.cell === d.cell && Math.hypot(p.pos[0]! - d.pos![0]!, p.pos[1]! - d.pos![1]!) < 5), `${at}: ${d.npc} does not stand there`);
      }
      if (own(s)) continue;
      const p = plans.find((x) => x.id === s.quest)!.steps.find((x) => x.act === s.act && x.stage === s.stage);
      assert.ok(p, `${at}: no such step in the plan`);
      for (const k of ['npc', 'topic', 'expectInfo'] as const) assert.equal(String(s[k]), String(p[k]), `${at}: ${k}`);
      // `sameInfo` names lines that say the same to somebody else. The plan takes the rank at which the giver first
      // names the errand (Eno: the third, Persius: the fourth); the two lines themselves ask for none, and the
      // scenario is taught the topic, so a new member will do.
      const choices = (l: unknown): string => JSON.stringify(((l ?? []) as { n: number; expectInfo: string }[]).map((x) => [x.n, x.expectInfo]));
      const seams = (l: unknown): string => JSON.stringify(((l ?? []) as { k: string }[]).map((x) => (/^(mt_s_fleetness|fg_vas)$/.test(s.quest) && s.stage === 10 && x.k === 'faction' ? { ...x, rank: 1 } : x)));
      assert.equal(choices(s.choices), choices(p.choices), `${at}: choices`);
      assert.equal(seams(s.seams), seams(p.seams), `${at}: seams`);
    }
    for (const q of m.WATCH) assert.equal(m.STEPS.filter((s) => s.quest === q).at(-1)!.stage, plans.find((p) => p.id === q)!.steps.at(-1)!.stage, `${id} plays ${q} to its end`);
  }
});

test('OT3-1906: MT_DB_Carecalmo is paid for the kill as well as for the talk', { skip: retail }, async () => {
  const { info } = (await data)!;
  const { STEPS } = await load<{ STEPS: Step[] }>('s1753');
  const s = STEPS.find((x) => x.quest === 'mt_db_carecalmo' && x.stage === 100)!;
  const i = info(s.topic!, s.expectInfo!);
  assert.equal(i?.actor, 'eno hlaalu');
  assert.match(i!.result!, /Journal MT_DB_Carecalmo 100/i);
  assert.deepEqual(i!.conds!.map((c) => [c.type, c.name.toLowerCase()]), [['6', 'carecalmo']], 'one condition: he is dead');
});

test('OT3-1906: s1751\'s rivals, reward and cattle', { skip: retail }, async () => {
  const { db, lists, scriptOf, info, placed } = (await data)!;
  const m = await load<{ CATTLE: string[]; LIST: string; LAIR: string; VIA: string; RIVAL_LAIR: string; RIVAL_VIA: string; RIVALS: Record<string, string>;
    RIVAL_AT: Record<string, { x: number; y: number }>; HEAD: string; TOPIC: string; WANTED: number; INFO: Record<string, string> }>('s1751');
  const flat = (id: string) => db.scripts.get(id)!.replace(/\s+/g, ' ');
  const cells = (id: string) => [...new Set(placed.filter((p) => p.id === id).map((p) => p.cell))];
  assert.match(flat('vampire_aundae_pc'), /set VampClan to 1/i);
  // the count
  for (const [who, r] of Object.entries(m.RIVALS)) {
    const at = placed.filter((p) => p.id === r);
    assert.deepEqual(at.map((p) => p.cell), [m.RIVAL_LAIR.toLowerCase()], r);
    assert.ok(Math.hypot(at[0]!.pos[0]! - m.RIVAL_AT[who]!.x, at[0]!.pos[1]! - m.RIVAL_AT[who]!.y) < 200, `${r}: the player lands beside them`);
    assert.equal(scriptOf.get(r), 'vampire_quarra', r);
  }
  assert.match(flat('vampire_quarra'), /GetJournalIndex "VA_VampHunter" == 90 \) if \( VampClan == 1 \) set VampKills to \( VampKills \+ 1 \)/i);
  // the reward
  assert.deepEqual(cells(m.HEAD), [m.LAIR.toLowerCase()]);
  const reward = info(m.TOPIC, m.INFO['reward']!)!, notYet = info(m.TOPIC, m.INFO['notYet']!)!;
  assert.match(reward.result!, /Journal "VA_VampHunter" 100/i);
  assert.ok(!/journal/i.test(notYet.result ?? ''), 'turned away: no journal');
  for (const i of [reward, notYet]) {
    assert.equal(i.actor, m.HEAD);
    assert.equal(Number(i.conds!.find((c) => c.name.toLowerCase() === 'vampkills')?.value), m.WANTED);
  }
  // the cattle
  assert.deepEqual([...lists.get(m.LIST)!].sort(), [...m.CATTLE].sort());
  for (const c of m.CATTLE) assert.equal(scriptOf.get(c), 'cattlescript', c);
  assert.deepEqual(cells(m.LIST), [m.LAIR.toLowerCase()]);
  assert.ok(!placed.some((p) => m.CATTLE.includes(p.id)), 'no placed cattle: a levelled spawn is the only target');
  assert.match(flat('cattlescript'), /OnDeath == 1 \) if \( GetJournalIndex "VA_VampHunter" == 100 \) Journal "VA_VampHunter" 110/i);
  for (const [via, cell] of [[m.VIA, m.LAIR], [m.RIVAL_VIA, m.RIVAL_LAIR]]) assert.ok(placed.some((p) => p.id === via && p.cell === cell!.toLowerCase()), `${via} is in ${cell}: the script line has a ref to run on`);
});

test('OT3-1906: s1752\'s writ, its two brothers and its hand-ins', { skip: retail }, async () => {
  const { db, info, placed } = (await data)!;
  const m = await load<{ INFO: Record<string, string>; QUEST: string; TOPIC: string; GIVER: string; HALL: string; NAVIL: string; RANES: string; VILLA: string; WRIT: string; BEFORE: string[] }>('s1752');
  const take = info(m.TOPIC, m.INFO['take']!)!;
  assert.match(take.result!, new RegExp(`Journal ${m.QUEST} 10[^]*additem "${m.WRIT}"`, 'i'));
  assert.deepEqual(take.conds!.map((c) => c.name.toLowerCase()).sort(), [...m.BEFORE].sort());
  for (const st of [80, 90]) {
    const i = info(m.TOPIC, m.INFO[String(st)]!)!;
    assert.match(i.result!, new RegExp(`Journal ${m.QUEST} 100`, 'i'), `the hand-in at ${st}`);
    assert.deepEqual(i.conds!.map((c) => [c.name.toLowerCase(), Number(c.value)]), [[m.QUEST, st]]);
  }
  const cells = (id: string) => placed.filter((p) => p.id === id).map((p) => p.cell);
  assert.deepEqual(cells(m.GIVER), [m.HALL.toLowerCase()]);
  assert.deepEqual(cells(m.NAVIL), [m.VILLA.toLowerCase()]);
  assert.deepEqual(cells(m.RANES), [], 'the second brother is placed nowhere');
  assert.match(db.scripts.get('bill_mt_writnavil')!, /placeatpc "?ranes ienith"?/i);
});

test('OT3-1906: s1755\'s two duels, line by line', { skip: retail }, async () => {
  const { db, info, placed, scriptOf } = (await data)!;
  type Line = { topic?: string; choice?: number; expectInfo: string; stage?: number };
  const m = await load<{ ASK: Line[]; ARGUE: Line[]; PAID: Line[]; TELL: Line[]; FREE: Line[]; FORCED: Record<string, { npc: string; info: string; from: number; stage: number }>;
    SON: string; MOTHER: string; CURSED: string; MANOR: string; TOMB: string; RICH: string; CURSE: string; RING: string; SHIELD: string; HEART: string }>('s1755');
  const writes = (i: Info, quest: string, st: number, at: string) => assert.match(i.result ?? '', new RegExp(`Journal\\s+"?${quest}"?\\s+${st}\\b`, 'i'), at);
  for (const [name, npc, quest] of [['ASK', m.MOTHER, m.RICH], ['ARGUE', m.SON, m.RICH], ['PAID', m.MOTHER, m.RICH], ['TELL', m.CURSED, m.CURSE], ['FREE', m.CURSED, m.CURSE]] as const) {
    let topic = '', offered = '';
    for (const l of m[name]) {
      const at = `${name} ${l.topic ?? l.choice}`;
      topic = l.topic ?? topic;
      const i = info(topic, l.expectInfo);
      assert.ok(i, `${at}: no INFO ${l.expectInfo} under "${topic}"`);
      assert.equal(i.actor, npc, at);
      if (l.stage) writes(i, quest, l.stage, at);
      else assert.ok(!/journal/i.test(i.result ?? ''), `${at} writes a stage the scenario does not wait for`);
      if (l.choice !== undefined) {
        assert.match(offered, new RegExp(`" ${l.choice}(\\s|$)`), `${at} is offered by the line before`);
        assert.deepEqual(i.conds!.filter((c) => c.type === '1' && c.fn === '50').map((c) => Number(c.value)), [l.choice], at);
      }
      offered = i.result ?? '';
    }
  }
  assert.match(info('convinced my son', m.PAID[0]!.expectInfo)!.result!, new RegExp(`additem "${m.RING}" 1`, 'i'));
  for (const x of [m.SHIELD, m.HEART]) assert.match(info('way to escape', m.FREE[0]!.expectInfo)!.result!, new RegExp(`Player->RemoveItem "${x}" 1`, 'i'));
  for (const [quest, g] of Object.entries(m.FORCED)) {
    const i = info('greeting 1', g.info)!;
    assert.equal(i.actor, g.npc);
    writes(i, quest, g.stage, `${quest}'s forced greeting`);
    assert.deepEqual(i.conds!.map((c) => [c.name.toLowerCase(), Number(c.value)]), [[quest, g.from]]);
    assert.match(db.scripts.get(scriptOf.get(g.npc)!)!, /ForceGreeting/i, `${g.npc}'s script greets`);
  }
  assert.match(db.scripts.get('sanvynscript')!.replace(/\s+/g, ' '), /player->GetHealth <= halfhealth \) StopCombat Player Journal "VA_VampRich" 65 ForceGreeting/i);
  for (const [npc, cell] of [[m.SON, m.MANOR], [m.MOTHER, m.MANOR], [m.CURSED, m.TOMB]]) assert.deepEqual(placed.filter((p) => p.id === npc).map((p) => p.cell), [cell!.toLowerCase()], npc);
});
