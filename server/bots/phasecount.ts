// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// HOW MANY WORLDS A CROWD ASKS FOR, counted without a server: the characters of storymix.ts, what their quests did to the people of
// each place (every op of phase-ref-effects.json, moves and first appearances included, which quest-effects.ts leaves out), put through
// the real PhaseIndex and PhaseBudget.
//   node --import tsx bots/phasecount.ts --data-dir <Data Files> --tables <build-tables.sh output> --plans <plans.json> --mix <storymix.ts>
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { overlayOf, peerKeyOfOverlay, PhaseIndex, type CellFacts, type Fact } from '../src/phase/facts';
import { arrivalsOf } from '../src/phase/relocate';
import { layer, put, without } from '../src/phase/layers';
import { PhaseBudget, DEFAULT_PHASE_CAPS, rankOfOverlay, type PhaseCaps } from '../src/phase/budget';
import { cellsVisible } from '../src/core/movement';
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Facts = Record<string, CellFacts>;
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const OUT = /^-?\d+,-?\d+$/;
const { values: v } = parseArgs({ options: { 'data-dir': { type: 'string' }, tables: { type: 'string' }, plans: { type: 'string' }, mix: { type: 'string' }, seeds: { type: 'string', default: '10' }, why: { type: 'string' }, only: { type: 'string' } } });
const J = (f: string): Any => JSON.parse(readFileSync(join(v.tables!, f), 'utf8'));
const mix: Any = await import(pathToFileURL(v.mix!).href), filter: Any = await import('../tools/dialogue-filter.mjs' as string);
const db: Any = filter.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(v['data-dir']!, f)).filter((f) => existsSync(f)));
console.error(`dialogue ${process.uptime()} s`);
const plansDoc: Any = JSON.parse(readFileSync(v.plans!, 'utf8')), plans: Any[] = plansDoc.plans, effects: Any = J('phase-ref-effects.json'), refsDoc: Any = J('phase-refs.json');
const planOf = new Map<string, Any>(plans.map((p) => [p.id, p]));
const names: Record<string, string> = Object.fromEntries(Object.entries({ ...J('phase-cells.json'), ...plansDoc.cells }).map(([k, x]: [string, Any]) => [k, x.name]));

// where every record stands, and whose copies are quest people
interface Ref { cell: string; key: string; stages: string[] }
const byId = new Map<string, Ref[]>(), actors = new Map<string, Ref[]>();
for (const [cell, refs] of Object.entries(refsDoc as Record<string, Record<string, Any>>)) for (const [key, r] of Object.entries(refs)) if (!r.home) byId.set(lc(r.id), [...(byId.get(lc(r.id)) ?? []), { cell, key, stages: r.stages ?? [] }]);
for (const [key, p] of db.placed as Map<string, Any>) if (p.cell && (db.npcs.has(p.id) || db.creatures.has(p.id))) actors.set(p.id, [...(actors.get(p.id) ?? []), { cell: p.cell, key, stages: [] }]);
const hidden = (id: string): boolean => db.hiddenAtStart.has(id);

/** What the stages did, in the order they were reached. */
function factsOf(story: Any): Facts {
  const f: Facts = {}, journal: Record<string, number> = {};
  const set = (r: Ref, x: Fact | undefined): void => { if (x) (f[r.cell] ??= {})[r.key] = x; else if (f[r.cell]) { delete f[r.cell]![r.key]; if (!Object.keys(f[r.cell]!).length) delete f[r.cell]; } };
  const dies = (id: string): void => { const at = actors.get(lc(id)); if (at?.length === 1) set(at[0]!, { t: 'dead' }); };
  const holds = (when: Any[] | undefined): boolean => (when ?? []).every((c) => { if (!c.quest) return true; const n = journal[c.quest] ?? 0; return c.cmp === 'ge' ? n >= c.value : c.cmp === 'gt' ? n > c.value : c.cmp === 'eq' ? n === c.value : c.cmp === 'lt' ? n < c.value : c.cmp === 'le' ? n <= c.value : n !== c.value; });
  for (const q of story.quests) {
    const plan = planOf.get(q.plan), steps: Any[] = [];
    let left = q.stages.length;
    for (const s of plan.steps) { if (typeof s.stage === 'number' && s.stage > 0 && left-- <= 0) break; steps.push(s); }
    for (const s of steps) {
      for (const m of s.seams ?? []) if (m.k === 'dead') dies(m.npc);
      if (s.act === 'kill' && s.npc) dies(s.npc);
      if (typeof s.stage !== 'number' || s.stage <= 0) continue;
      journal[q.quest] = Math.max(journal[q.quest] ?? 0, s.stage);
      for (const e of effects.stages[`${q.quest}:${s.stage}`] ?? []) {
        if (!e.target || e.target === 'player' || !holds(e.when) || !holds((e.also ?? []).filter((c: Any) => c.quest))) continue;
        if (String(e.source).startsWith('info:') && s.expectInfo && ![s.expectInfo, ...(s.sameInfo ?? [])].some((i: string) => e.source.endsWith(':' + i))) continue; // another line of this stage
        const id = lc(e.target), all = byId.get(id) ?? [], listed = all.filter((r) => r.stages.includes(`${q.quest}:${s.stage}`)), at = e.implicit ? listed : listed.length === 1 ? listed : [];
        for (const r of at) {
          const cur = f[r.cell]?.[r.key];
          if (cur?.t === 'dead' && e.op !== 'resurrect') continue;
          if (e.op === 'disable' || e.op === 'delete') { if (cur?.t !== 'disabled') { if (layer(cur, 'enabled') && !layer(cur, 'moved')) set(r, without(cur, 'enabled')); else set(r, put(cur, { t: 'disabled' })); } }
          else if (e.op === 'enable') { if (layer(cur, 'disabled')) set(r, without(cur, 'disabled')); else if (!layer(cur, 'enabled')) set(r, put(cur, { t: 'enabled' })); }
          else if (e.op === 'kill') { if (db.npcs.has(id) || db.creatures.has(id)) set(r, { t: 'dead' }); }
          else if (e.op === 'resurrect') { if (cur?.t === 'dead') set(r, undefined); }
          else if (e.op === 'move' && (e.cmd === 'positioncell' || e.cmd === 'position')) {
            const [x, y, z, rot] = e.args.map(Number), cell = e.cmd === 'positioncell' ? lc(e.args[4]) : OUT.test(r.cell) ? `${Math.floor(x / 8192)},${Math.floor(y / 8192)}` : r.cell;
            set(r, put(cur, { t: 'moved', cell, pos: [x, y, z], rot: [0, 0, (rot || 0) * Math.PI / 180], here: true } as unknown as Fact));
          }
        }
      }
    }
  }
  for (const k of story.kills) set({ cell: k.cellKey, key: k.refKey, stages: [] }, { t: 'dead' });
  return f;
}
const actorIds = new Map<string, string>(); for (const [key, p] of db.placed as Map<string, Any>) actorIds.set(key, p.id);

// places: the towns by the name of their cells, and the busy rooms
const townOf = (cell: string): string | undefined => { const n = lc(names[cell] ?? (OUT.test(cell) ? '' : cell)); return ['seyda neen', 'balmora', 'ald-ruhn', 'vivec', 'sadrith mora', 'mournhold', 'caldera', 'pelagiad', 'raven rock', 'gnisis', 'suran', 'fort frostmoth', 'ebonheart', 'tel aruhn', 'skaal village'].find((t) => n.startsWith(t)); };
const people: { cellKey: string; refKey: string }[] = [];
for (const [id, at] of actors) if (at.length === 1 && db.npcs.has(id) && !db.npcs.get(id)?.corpse && !hidden(id) && townOf(at[0]!.cell)) people.push({ cellKey: at[0]!.cell, refKey: at[0]!.key });

/** `copies`: the people the simulator must stand up a second time for this world (at rest somewhere else, or placed within the cell). */
const foot: Any = await import('../tools/quest-foot.mjs' as string), fightOf: Map<string, number> = foot.fightsOf(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(v['data-dir']!, f)).filter((f) => existsSync(f)));
const privateKill = (id: string): string | undefined => { const at = actors.get(lc(id)); return at?.length === 1 && (fightOf.get(lc(id)) ?? 0) < 80 ? at[0]!.cell : undefined; };
interface Asked { key?: string; rank: number; copies: number }
interface Who { facts: Facts; next: string; fights?: string; story: Any; arr: ReturnType<typeof arrivalsOf>; keys: Map<string, Asked> }
function crowd(n: number, shares: Any, seed: number): Who[] {
  return Array.from({ length: n }, (_, i) => {
    const story = mix.storyOf(i, plans, shares, { seed, people }), last = story.quests.at(-1);
    // They are where one of their unfinished quests goes on, else at a place their plans name.
    const open = story.quests.map((q: Any) => ({ q, p: planOf.get(q.plan) })).filter((x: Any) => x.q.stages.length < x.p.steps.filter((s: Any) => s.stage > 0).length);
    const g = mix.rng(seed * 31 + i), o = open[Math.floor(g() * open.length)];
    let next = '-2,-9', fights: string | undefined;
    if (o) { const s = o.p.steps.filter((x: Any) => x.stage > 0)[o.q.stages.length]; next = lc(s?.cell) || next; const from = o.p.steps.indexOf(s), pre = o.p.steps.slice(0, from).reverse(); for (const k of pre) { if (k.stage > 0) break; if (k.act === 'kill') fights = privateKill(k.npc) ?? fights; } for (const m of s?.seams ?? []) if (m.k === 'dead') fights = privateKill(m.npc) ?? fights; if (s?.act === 'kill') fights = privateKill(s.npc) ?? fights; } else if (last) next = lc(planOf.get(last.plan).steps.find((s: Any) => s.cell)?.cell) || next;
    const facts = factsOf(story), arr = arrivalsOf(facts), keys = new Map<string, Asked>();
    for (const c of new Set([...Object.keys(facts), ...arr.keys()])) { const o = overlayOf(facts[c], c, arr.get(c)); keys.set(c, { key: peerKeyOfOverlay(o), rank: rankOfOverlay(o), copies: o.arrived?.length ?? 0 }); }
    return { facts, next, ...(fights ? { fights } : {}), story, arr, keys };
  });
}
const cells = [...new Set([...Object.keys(refsDoc), ...people.map((p) => p.cellKey)])];
/** Everybody at one place: how many of them the real budget leaves without their world. */
function refused(near: Map<string, { n: number; rank: number }>, caps: PhaseCaps): { all: number; rank1: number } {
  const b = new PhaseBudget(caps, { regionOf: () => 'world' });
  b.reconcile(new Map([['x', new Map([...near].map(([k, x]) => [k, { near: x.n, online: x.n, rank: x.rank as 0 | 1 | 2 }]))]]));
  let all = 0, rank1 = 0;
  for (const [k, x] of near) if (!b.admittedIn('x', k)) { all += x.n; if (x.rank === 1) rank1 += x.n; }
  return { all, rank1 };
}
const med = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;
const label = (c: string): string => (OUT.test(c) ? `${names[c] ?? '?'} (${c})` : c);
const NS = [25, 50, 100, 256], S = Number(v.seeds);
const shares: Record<string, Any> = {};
for (const [k, x] of Object.entries(mix.MIXES as Record<string, Any>)) { shares[k] = x; shares[`${k}+20% killers`] = { ...x, killers: 20, victims: 3 }; }

for (const [name, sh] of Object.entries(shares)) {
  if (v.only && !name.match(v.only)) continue;
  // A. everybody of the crowd at this one place
  const rows = new Map<string, number[][]>(), high = new Map<string, number[][]>(), base = new Map<string, number[]>(), copies = new Map<string, number[]>(), out = new Map<string, number[][]>();
  const crowds = Array.from({ length: S }, (_, s) => crowd(256, sh, s + 1));
  for (const cell of cells) for (const [ni, n] of NS.entries()) for (const c of crowds) {
    const ks = new Map<string, number>(), near = new Map<string, { n: number; rank: number }>(); let plain = 0, cp = 0;
    for (const w of c.slice(0, n)) { const k = w.keys.get(cell); if (k?.key) { if (!ks.has(k.key)) cp += k.copies; ks.set(k.key, k.rank); const m = near.get(k.key); if (m) m.n++; else near.set(k.key, { n: 1, rank: k.rank }); } else plain++; }
    (rows.get(cell) ?? rows.set(cell, [[], [], [], []]).get(cell)!)[ni]!.push(ks.size);
    (high.get(cell) ?? high.set(cell, [[], [], [], []]).get(cell)!)[ni]!.push([...ks.values()].filter((r) => r > 0).length);
    { const r = refused(near, DEFAULT_PHASE_CAPS); (out.get(cell) ?? out.set(cell, [[], [], [], []]).get(cell)!)[ni]!.push(r.all); }
    if (n === 256) copies.set(cell, [...(copies.get(cell) ?? []), cp]);
    if (n === 256) base.set(cell, [...(base.get(cell) ?? []), plain / n]);
  }
  console.error(`crowds ${process.uptime()} s`);
  console.log(`\n== ${name}: ALL N AT ONE PLACE, distinct worlds (median of ${S} crowds); in brackets those with a quest person of their own there; % with nothing changed; copies at rest the simulator needs at 256 (it takes 16 in a cell)`);
  for (const [cell, r] of [...rows].sort((a, b) => med(b[1][3]!) - med(a[1][3]!)).slice(0, 32)) console.log(`${label(cell).padEnd(48)} ${r.map((a, i) => `${med(a)} (${med(high.get(cell)![i]!)})`.padStart(10)).join('')}   ${Math.round(100 * med(base.get(cell)!))}%   ${med(copies.get(cell)!)}   without their world ${out.get(cell)!.map((x) => med(x)).join('/')}`);
  if (sh.killers) { // C. the killers killed here: N in this town's cells, their victims among its own people
    const byTown = new Map<string, typeof people>(); for (const p of people) { const t = townOf(p.cellKey)!; byTown.set(t, [...(byTown.get(t) ?? []), p]); }
    for (const share of [5, 10, 20, 40]) for (const t of ['seyda neen', 'balmora', 'ald-ruhn', 'vivec']) {
      const folk = byTown.get(t) ?? [], at = NS.map((n) => { const r = crowds.map((c, s) => {
        const g = mix.rng(s * 977 + share), cellKeys = new Map<string, Map<string, { n: number; rank: number }>>();
        const worlds = c.slice(0, n).map((w) => { const f: Facts = {}; if (g() * 100 < share) for (let k = 1 + Math.floor(g() * 3); k > 0; k--) { const x = folk[Math.floor(g() * folk.length)]!; (f[x.cellKey] ??= {})[x.refKey] = { t: 'dead' }; } return { w, f }; });
        for (const { w, f } of worlds) for (const cell of new Set([...Object.keys(f), ...w.keys.keys()])) { if (townOf(cell) !== t) continue; const o = overlayOf({ ...w.facts[cell], ...f[cell] }, cell, w.arr.get(cell)), k = peerKeyOfOverlay(o); if (!k) continue; const m = cellKeys.get(cell) ?? cellKeys.set(cell, new Map()).get(cell)!, x = m.get(k); if (x) x.n++; else m.set(k, { n: 1, rank: rankOfOverlay(o) }); }
        const top = [...cellKeys.values()].sort((a, b) => b.size - a.size)[0] ?? new Map();
        return [[...top.values()].filter((x) => x.rank === 0).length, [...top.values()].filter((x) => x.rank === 1).length, refused(top, DEFAULT_PHASE_CAPS).all, refused(top, { ...DEFAULT_PHASE_CAPS, reservePerCell: 6 }).all];
      }); return `${med(r.map((x) => x[0]!))}+${med(r.map((x) => x[1]!))} (${med(r.map((x) => x[2]!))}, ${med(r.map((x) => x[3]!))})`; });
      console.log(`KILLERS ${name} ${share}% of the crowd killed 1 to 3 of the ${folk.length} people of ${t}: fullest cell: worlds of rank 0 + rank 1 (people without theirs; with 6 kept instead of 12) at ${NS.join('/')} people there: ${at.join(' / ')}`);
    }
  }
  { // D. private fights a quest asks for: whose next step is to kill somebody who is not hostile by himself, all at the same moment
    const at = NS.map((n) => { const m = new Map<string, number[]>(); crowds.forEach((c, s) => { for (const w of c.slice(0, n)) if (w.fights) { const a = m.get(w.fights) ?? m.set(w.fights, Array(S).fill(0)).get(w.fights)!; a[s]!++; } }); return [...m].map(([k, a]) => [k, Math.max(...a)] as const).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, x]) => `${label(k)} ${x}`).join(', '); });
    console.log(`FIGHTS ${name}: most people in one crowd whose next step is a private kill in the same cell, at ${NS.join('/')}: ${at.join(' / ')}`);
  }
  // B. everybody where their quest goes on
  for (const [what, caps] of [['24/240', DEFAULT_PHASE_CAPS], ['48/240', { ...DEFAULT_PHASE_CAPS, perCell: 48, reservePerCell: 24 }]] as [string, PhaseCaps][]) for (const n of NS) {
    const sum = { capped: [] as number[], region: [] as number[], most: [] as number[], full: new Map<string, number>() };
    for (const c of crowds) {
      const who = c.slice(0, n), arr = who.map((w) => w.arr), budget = new PhaseBudget(caps, { regionOf: () => 'world' });
      const members = who.map((w, i) => ({ id: i, charId: String(i), cellKey: w.next }));
      const idx = new PhaseIndex({ facts: (id: string) => who[Number(id)]!.facts, members: () => members, visible: cellsVisible, arrivals: (id: string, cell: string) => arr[Number(id)]!.get(cell), arrivalCells: (id: string) => arr[Number(id)]!.keys() } as never, budget);
      idx.reconcile();
      const st = budget.stats(['world'])[0]!, list = budget.cappedList();
      const hit = new Set<number>(); for (const l of list) members.forEach((m) => { if (m.cellKey === l.cellKey && idx.wantedKeyOf(m.charId, l.cellKey) === l.key) hit.add(m.id); });
      sum.capped.push(hit.size); sum.region.push(st.active); sum.most.push(st.maxDemandPerCell);
      for (const cl of new Set(list.map((l) => l.cellKey))) sum.full.set(cl, (sum.full.get(cl) ?? 0) + 1);
    }
    console.log(`SPREAD ${name} caps ${what} N=${n}: standing in a place where their world is refused ${med(sum.capped)} (most ${Math.max(...sum.capped)}); most asked in one cell ${med(sum.most)}; worlds held in all ${med(sum.region)}; full: ${[...sum.full].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, k]) => `${label(c)} ${k}/${S}`).join(', ')}`);
  }
  for (const why of (v.why ?? '').split(';').filter(Boolean)) {
    const count = new Map<string, number>();
    for (const c of crowds) for (const w of c) { const o = overlayOf(w.facts[why], why, w.arr.get(why)); for (const k of ['enabled', 'disabled', 'arrived'] as const) for (const r of o[k] ?? []) { const t = `${k} ${actorIds.get(r) ?? r}`; count.set(t, (count.get(t) ?? 0) + 1); } }
    console.log(`WHY ${why}: ${[...count].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, n]) => `${k} ${(100 * n / (256 * S)).toFixed(1)}%`).join('; ')}`);
  }
}
process.exit(0);
