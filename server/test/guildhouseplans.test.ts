// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (the guild and house quest audits, docs/quest-audit/guilds.md and houses-handover.md): EVERY PLAN OF THE
// QUEST-MATRIX PRESETS `guilds` AND `houses`, AND THE VAMPIRE CLANS' (va_), CHECKED AGAINST THE RULES THAT LET MANY PLAYERS DO THE SAME QUEST.
//
// The plans, the script classes, the phase refs, the kill targets and the quest items are all generated from the
// retail masters here, so a change of a generator that would break one quest names that quest. The rules:
//   kills      - a target is either fought in a private fork (AI Fight under 80) or listed as a story kill (its shared
//                body stands again, its killers keep it dead); one placed nowhere is spawned by a script and is a
//                story kill, so the server owes it again (finding 481); a count never asks for more than are placed;
//   items      - what a step needs is a quest item (every character finds their own), is handed over by dialogue or a
//                script, or lies about in more copies than a quest item may have;
//   scripts    - a stage no dialogue writes is written on the player's own client, by a script something runs;
//   followers  - whoever a line's dialogue or script sends after the player is a phase ref, so each player gets a copy;
//   speakers   - whoever a step talks to is not worn out by a stranger's fight: a private fork, a story kill or a
//                phase ref (both stand again after two game hours instead of 72);
//   effects    - whatever a line or script of a quest hides, shows, moves or puts something into is a phase ref, so the
//                change is kept for the character who caused it and for nobody else;
//   globals    - a global a step tests is a story global, which every character holds for themselves;
//   locals     - a local that dialogue of these quests tests is never written by a world-class script alone.
// Skipped without the retail masters (CI, the peer image): the per-rule unit tests cover the server side.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Bloodmoon.esm')));
const skip = MW ? false : 'no retail masters under play/mwdata';

const MINE = /^(fg|mg|tg|mt|va|hh|hr|ht|tt)_/;
const FORK_BELOW_FIGHT = 80; // phase/fork.ts: a content actor under this is fought in a private fork
const MAX_PLACED = 3; // tools/quest-items.mjs: more copies than this and an item is ordinary loot

type Seam = { k: string; id?: string; npc?: string; n?: number; name?: string };
type Step = { act: string; stage: number; npc?: string; script?: string; seams?: Seam[] };
type Plan = { kind: string; id: string; exp?: string; steps: Step[] };
type Info = { actor?: string; result?: string; conds?: { type: string; name: string; cmp: string; value: number }[] };
type Rec = { type: string; subs: [string, Buffer][] };
type Cls = Record<string, { run: string; attachedTo?: string[]; startedBy?: string[] }>;

const code = (t: string | undefined): string => String(t ?? '').replace(/;.*$/gm, '');
const JOURNAL = /\bjournal\s*,?\s*"?([a-z0-9_']+)"?\s*,?\s*(\d+)/gi;

const data = skip ? undefined : (async () => {
  const at = async (f: string) => await import(join(import.meta.dirname, '..', 'tools', f)) as Record<string, (...a: unknown[]) => unknown>;
  const [sq, qp, qi, er, ca] = await Promise.all(['scan-quests.mjs', 'quest-plans.mjs', 'quest-items.mjs', 'esm-reader.mjs', 'content-args.mjs'].map(at));
  const files = ca!['defaultContentList']!(MW) as string[];
  const all = qp!['buildPlans']!(files) as { plans?: Plan[] } | Plan[];
  const plans = (Array.isArray(all) ? all : all.plans!).filter((p) => p.kind !== 'quest' || (p.exp === 'morrowind' && MINE.test(p.id)));
  const db = sq!['load']!(files) as { scripts: Map<string, string>; dials: Map<string, { id: string; infos: Map<string, Info> }>; placed: Map<string, { id: string; cell: string }> };
  const tables = sq!['scan']!(files) as { scriptClasses: Cls; storyKills: Record<string, unknown[]>; refs: Record<string, Record<string, unknown>> };
  const state = qi!['newState']!();
  const zstr = er!['zstr'] as unknown as (b: Buffer) => string;
  const sub = er!['sub'] as unknown as (r: Rec, n: string) => Buffer | undefined;
  const actors = new Map<string, { fight: number; script: string }>(), inv = new Map<string, [string, number][]>();
  for (const f of files) for (const r of er!['readRecords']!(f) as Iterable<Rec>) {
    qi!['collect']!(state, r);
    if (r.type !== 'NPC_' && r.type !== 'CREA' && r.type !== 'CONT') continue;
    const id = zstr(sub(r, 'NAME')!).toLowerCase();
    inv.set(id, r.subs.filter(([k]) => k === 'NPCO').map(([, v]) => [zstr(v.subarray(4, 36)).toLowerCase(), Math.abs(v.readInt32LE(0))]));
    const aidt = sub(r, 'AIDT'), scri = sub(r, 'SCRI');
    if (r.type !== 'CONT') actors.set(id, { fight: aidt ? aidt.readUInt8(2) : 0, script: scri ? zstr(scri).toLowerCase() : '' });
  }
  const items = new Set((qi!['finish']!(state) as { questItems: string[] }).questItems);
  const placed = new Map<string, { key: string; cell: string }[]>();
  for (const [key, p] of db.placed) (placed.get(p.id) ?? placed.set(p.id, []).get(p.id)!).push({ key, cell: p.cell });
  const infos = [...db.dials.values()].flatMap((d) => [...d.infos.values()]);
  const isStoryGlobal = sq!['isStoryGlobal'] as unknown as (g: string) => boolean;
  return { plans, db, tables, actors, inv, items, placed, infos, isStoryGlobal };
})();

/** Everything wrong with a rule, by plan, so a failure is a short list of quests and never a table dump. */
const none = (bad: string[], what: string): void => assert.equal(bad.length, 0, `${what}: ${bad.length}\n  ${bad.slice(0, 20).join('\n  ')}`);

test('guild and house plans: all 306 are generated', { skip }, async () => {
  const { plans } = (await data)!;
  const by = (re: RegExp) => plans.filter((p) => p.kind === 'quest' && re.test(p.id)).length;
  assert.deepEqual({ guilds: by(/^(fg|mg|tg|mt)_/), clans: by(/^va_/), houses: by(/^(hh|hr|ht)_/), temple: by(/^tt_/), ranks: plans.filter((p) => p.kind !== 'quest').length },
    { guilds: 146, clans: 13, houses: 102, temple: 31, ranks: 14 });
});

test('guild and house plans: every kill target can be killed by the next player too', { skip }, async () => {
  const { plans, db, actors, placed, tables } = (await data)!;
  const bad: string[] = []; let seen = 0;
  for (const p of plans) for (const s of p.steps) {
    const targets = [...(s.act === 'kill' && s.npc ? [{ npc: s.npc, n: 1 }] : []),
      ...(s.seams ?? []).filter((q) => q.k === 'dead' && q.npc).map((q) => ({ npc: q.npc!, n: q.n ?? 1 }))];
    for (const { npc, n } of targets) {
      seen++;
      const a = actors.get(npc), at = placed.get(npc)?.length ?? 0, story = (tables.storyKills[npc]?.length ?? 0) > 0;
      if (!a) bad.push(`${p.id}:${s.stage} ${npc}: no such actor`);
      else if (at === 0 && !story) bad.push(`${p.id}:${s.stage} ${npc}: placed nowhere and not owed to anyone`);
      else if (at > 0 && at < n) bad.push(`${p.id}:${s.stage} ${npc}: needs ${n}, ${at} placed`);
      else if (a.fight >= FORK_BELOW_FIGHT && !story) bad.push(`${p.id}:${s.stage} ${npc}: a shared fight, and no story kill`);
    }
  }
  // Known, OT3-1928: the shrine's cuirass wants this one dead, and it stands again after 72 game hours, not two.
  const SLOW = new Set(['tt_ruddyman:dreugh_koal']);
  // The plans name one target a step; a quest script may count a second one (MT_WritVendu's pair, Navil's brother).
  for (const [id, t0] of db.scripts) {
    const t = code(t0), q = [...t.matchAll(JOURNAL)].map((m) => m[1]!.toLowerCase()).find((n) => MINE.test(n));
    if (!q || !(tables.scriptClasses[id]?.attachedTo?.length || tables.scriptClasses[id]?.startedBy?.length)) continue;
    for (const m of t.matchAll(/\bgetdeadcount\s*,?\s*(?:"([^"]+)"|([\w'-]+))/gi)) {
      const npc = (m[1] ?? m[2])!.toLowerCase(), a = actors.get(npc), story = (tables.storyKills[npc]?.length ?? 0) > 0;
      seen++;
      if (!a) bad.push(`${q} (${id}) ${npc}: no such actor`);
      else if (!placed.has(npc) && !story) bad.push(`${q} (${id}) ${npc}: placed nowhere and not owed to anyone`);
      else if (a.fight >= FORK_BELOW_FIGHT && !story && !SLOW.has(`${q}:${npc}`)) bad.push(`${q} (${id}) ${npc}: a shared fight, and no story kill`);
    }
  }
  // ...and a stage a dead actor's own script writes (Hrelvesuu, the clans' cattle): the same two ways, or a levelled
  // spawn, whose list is rolled again after the kill (OT3-664).
  for (const [id, t0] of db.scripts) {
    const t = code(t0), q = [...t.matchAll(JOURNAL)].map((m) => m[1]!.toLowerCase()).find((n) => MINE.test(n));
    if (!q || !/\bondeath\b/i.test(t)) continue;
    for (const [npc, a] of actors) {
      if (a.script !== id) continue;
      seen++;
      if (a.fight >= FORK_BELOW_FIGHT && placed.has(npc) && !(tables.storyKills[npc]?.length ?? 0)) bad.push(`${q} (${id}) ${npc}: a shared fight, and its script's stage is no story kill`);
    }
  }
  assert.ok(seen > 90, `${seen} kill targets looked at`);
  none(bad, 'kill targets the first player uses up');
});

test('guild and house plans: every item a step needs is there for the next player too', { skip }, async () => {
  const { plans, db, items, inv, actors, placed, infos } = (await data)!;
  const copies = new Map<string, number>();
  const add = (id: string, n: number) => copies.set(id, (copies.get(id) ?? 0) + n);
  for (const [id, at] of placed) add(id, at.length);
  for (const [o, l] of inv) for (const [i, n] of l) add(i, n * (placed.get(o)?.length ?? 0));
  const given = new Set<string>();
  for (const t of [...db.scripts.values(), ...infos.map((i) => i.result)])
    for (const m of code(t).matchAll(/\b(?:additem|placeatpc|placeitem|placeitemcell)\s*,?\s*(?:"([^"]+)"|([\w'-]+))/gi)) given.add((m[1] ?? m[2])!.toLowerCase());
  const bad: string[] = []; let seen = 0;
  for (const p of plans) for (const s of p.steps) for (const q of s.seams ?? []) {
    if (q.k !== 'item' || !q.id) continue;
    seen++;
    // Finding 484: only bodies hold it and the step wants them all: one lost with its body ends the quest.
    const bodies = [...inv].filter(([o, l]) => actors.has(o) && placed.has(o) && l.some(([i]) => i === q.id));
    if (bodies.length && !items.has(q.id) && !placed.has(q.id) && (copies.get(q.id) ?? 0) <= (q.n ?? 1)) bad.push(`${p.id}:${s.stage} ${q.id}: wants all ${copies.get(q.id)}, and a body left behind keeps one`);
    if (items.has(q.id) || given.has(q.id) || (copies.get(q.id) ?? 0) > MAX_PLACED) continue;
    bad.push(`${p.id}:${s.stage} ${q.id}: ${copies.get(q.id) ?? 0} copies, no quest item, nobody hands it over`);
  }
  assert.ok(seen > 100, `${seen} needed items looked at`);
  none(bad, 'items the first player uses up');
});

test('guild and house plans: a stage only scripts write is written on the player\'s own client', { skip }, async () => {
  const { db, tables, infos } = (await data)!;
  const spoken = new Set<string>();
  for (const i of infos) for (const m of code(i.result).matchAll(JOURNAL)) spoken.add(`${m[1]!.toLowerCase()}:${m[2]}`);
  const writers = new Map<string, string[]>();
  for (const [id, t] of db.scripts) for (const m of code(t).matchAll(JOURNAL)) {
    const k = `${m[1]!.toLowerCase()}:${m[2]}`;
    if (MINE.test(k)) writers.set(k, [...(writers.get(k) ?? []), id]);
  }
  // Cut content of the retail game: the script is attached to nothing, and the quest ends without the stage.
  const CUT = new Set(['tt_hassour:50', 'tt_mawia:50', 'tt_ministryheathen:30', 'tt_mountkand:11', 'tt_mountkand:12', 'tt_mountkand:13', 'tt_staralor:60']);
  const bad: string[] = [];
  for (const [k, l] of writers) {
    if (spoken.has(k) || CUT.has(k)) continue;
    const live = l.filter((id) => (tables.scriptClasses[id]?.attachedTo?.length ?? 0) + (tables.scriptClasses[id]?.startedBy?.length ?? 0) > 0);
    if (!live.length) bad.push(`${k}: ${l.join(' ')}: nothing runs it`);
    for (const id of live) if (tables.scriptClasses[id]!.run !== 'client') bad.push(`${k}: ${id} is ${tables.scriptClasses[id]!.run}`);
  }
  assert.ok(writers.size > 100, `${writers.size} script-written stages looked at`);
  none(bad, 'stages written away from the player');
});

test('guild and house plans: whoever a quest sends after the player follows each player separately', { skip }, async () => {
  const { plans, db, tables, actors, placed, infos } = (await data)!;
  const FOLLOW = /(?:("[^"]+"|[\w']+)\s*->\s*)?\bai(?:follow|escort)\w*\s*,?\s*"?player\b/gi;
  const who = new Map<string, string>();
  const note = (id: string | undefined, why: string) => { if (id) who.set(id.replace(/"/g, '').toLowerCase(), why); };
  const quest = (t: string) => [...t.matchAll(/\b(?:fg|mg|tg|mt|va|hh|hr|ht|tt)_\w+/gi)][0]?.[0];
  const cast = new Map<string, string>(); // the people of these plans: their own script may name no quest (eleedalscript)
  for (const p of plans) for (const s of p.steps) if (s.npc && actors.get(s.npc)?.script) cast.set(actors.get(s.npc)!.script, p.id);
  cast.delete('slavescript'); // every slave's: following is optional, the quests ask for freeing them
  for (const [id, t0] of db.scripts) {
    const t = code(t0), q = quest(t) ?? cast.get(id);
    if (!q) continue;
    for (const m of t.matchAll(FOLLOW)) if (m[1]) note(m[1], `${q} (${id})`); else for (const [a, r] of actors) if (r.script === id) note(a, `${q} (${id})`);
  }
  for (const i of infos) {
    const q = quest(`${code(i.result)} ${(i.conds ?? []).filter((c) => c.type === '4').map((c) => c.name).join(' ')}`);
    if (q) for (const m of code(i.result).matchAll(FOLLOW)) note(m[1] ?? i.actor, `${q} (dialogue)`);
  }
  const bad: string[] = [];
  for (const [id, why] of who) for (const at of placed.get(id) ?? []) if (!tables.refs[at.cell]?.[at.key]) bad.push(`${id} ${at.key}: ${why}: one owner for the whole world`);
  assert.ok(who.size >= 20, `${who.size} followers looked at`);
  none(bad, 'followers two players would share');
});

test('guild and house plans: a stranger\'s fight never takes the speaker of a step away', { skip }, async () => {
  const { plans, actors, placed, tables } = (await data)!;
  const bad: string[] = []; let seen = 0;
  for (const p of plans) for (const s of p.steps) {
    if (s.act !== 'talk' || !s.npc) continue;
    seen++;
    const a = actors.get(s.npc);
    if (!a || !placed.has(s.npc)) bad.push(`${p.id}:${s.stage} ${s.npc}: placed nowhere`);
    else if (a.fight >= FORK_BELOW_FIGHT && !tables.storyKills[s.npc]?.length && !placed.get(s.npc)!.every((at) => tables.refs[at.cell]?.[at.key])) bad.push(`${p.id}:${s.stage} ${s.npc}: AI Fight ${a.fight}, no story kill, no phase ref`);
  }
  assert.ok(seen > 600, `${seen} talks looked at`);
  none(bad, 'speakers a stranger can kill for everyone');
});

test('guild and house plans: what a quest hides, shows, moves or fills changes for that character only', { skip }, async () => {
  const { db, tables, placed, infos } = (await data)!;
  const mine = (t: string, conds: Info['conds'] = []) => [...t.matchAll(/\b(?:journal|getjournalindex)\s*,?\s*"?(\w+)/gi)].map((m) => m[1]!.toLowerCase())
    .concat(conds.filter((c) => c.type === '4').map((c) => c.name.toLowerCase())).find((q) => MINE.test(q));
  const texts: [string, string][] = [];
  for (const [id, t] of db.scripts) if (mine(code(t)) && (tables.scriptClasses[id]?.attachedTo?.length || tables.scriptClasses[id]?.startedBy?.length)) texts.push([`${mine(code(t))} (${id})`, code(t)]);
  for (const i of infos) if (mine(code(i.result), i.conds)) texts.push([`${mine(code(i.result), i.conds)} (${i.actor ?? 'dialogue'})`, code(i.result)]);
  const bad = new Set<string>(); let seen = 0;
  for (const [where, t] of texts) for (const m of t.matchAll(/(?:"([^"]+)"|([\w'-]+))\s*->\s*"?(enable|disable|positioncell|position|additem)\b/gi)) {
    const id = (m[1] ?? m[2])!.toLowerCase();
    if (id === 'player') continue;
    seen++;
    for (const at of placed.get(id) ?? []) if (!tables.refs[at.cell]?.[at.key]) bad.add(`${where} ${m[3]!.toLowerCase()} ${id} ${at.key}`);
  }
  assert.ok(seen > 60, `${seen} effects looked at`);
  none([...bad], 'effects everyone would see');
});

test('guild and house plans: a global a step tests is each character\'s own', { skip }, async () => {
  const { plans, infos, isStoryGlobal } = (await data)!;
  const names = new Map<string, string>();
  for (const p of plans) for (const s of p.steps) for (const q of s.seams ?? []) if (q.k === 'global') names.set(String(q.name ?? '').toLowerCase(), `${p.id}:${s.stage}`);
  // ...and every global a line about these quests tests or sets: a plan names only what it has to set by hand, so the
  // clans' count of dead rivals (VampKills) was in none.
  for (const i of infos) {
    if (!(i.conds ?? []).some((c) => c.type === '4' && MINE.test(c.name)) && ![...code(i.result).matchAll(JOURNAL)].some((m) => MINE.test(m[1]!.toLowerCase()))) continue;
    for (const c of i.conds ?? []) if (c.type === '2') names.set(c.name.toLowerCase(), `${i.actor ?? 'dialogue'}`);
  }
  assert.ok(names.size >= 4, `${names.size} globals looked at`);
  none([...names].filter(([n]) => !n || !isStoryGlobal(n)).map(([n, at]) => `${at} ${n}`), 'globals everyone shares');
});

test('guild and house plans: no local their dialogue tests is written by the world alone', { skip }, async () => {
  const { db, tables, infos } = (await data)!;
  const tested = new Set<string>();
  for (const i of infos) {
    if (!(i.conds ?? []).some((c) => c.type === '4' && MINE.test(c.name)) && ![...code(i.result).matchAll(JOURNAL)].some((m) => MINE.test(m[1]!.toLowerCase()))) continue;
    for (const c of i.conds ?? []) if (c.type === '3' && c.name !== 'nolore') tested.add(c.name.toLowerCase());
  }
  const bad: string[] = [];
  for (const name of tested) {
    const re = new RegExp(`\\bset\\s+(?:(?:"[^"]+"|[\\w']+)\\s*\\.\\s*)?${name}\\s+to\\b`, 'i');
    const w = [...db.scripts].filter(([id, t]) => re.test(code(t)) && (tables.scriptClasses[id]?.attachedTo?.length ?? 0) + (tables.scriptClasses[id]?.startedBy?.length ?? 0) > 0).map(([id]) => id);
    if (w.length && w.every((id) => tables.scriptClasses[id]?.run === 'world')) bad.push(`${name}: ${w.join(' ')}`);
  }
  assert.ok(tested.size > 10, `${tested.size} locals looked at`);
  none(bad, 'locals only the peer writes');
});
