// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1500: TWO PLAYERS AT ONE FLOOR. Each drops things and picks up what lies there, also the other's, also both at once,
// while either line dies after any message or the server is killed: both packs, all chests and the floor together hold what they held.
// OMW_SEED, OMW_RUNS, OMW_STEPS: other stories, more of them, longer ones. Seed 102 lost a ring before finding 1500.
import test from 'node:test';
import assert from 'node:assert/strict';
import { settle } from './partygroup';
import { GOLD, RING, SHIELD, Mover, everywhere, kill, play, start } from './everyplace';
import { GROUP_CELL } from './partygroup';
const RULES = { warmMoves: true, opFirst: true }, IDS = [RING, GOLD, SHIELD];
const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }, { id: SHIELD, n: 1 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };
const dice = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
type Placed = Record<string, { recordId: string; count?: number }>;
/** What lies there, as whoever stands there sees it. */
async function look(m: Mover): Promise<void> {
  const doc = await (m.w.server.world as unknown as { cells: { get(k: string): Promise<{ placed: Placed }> } }).cells.get(m.cell);
  m.floor.clear();
  for (const [k, p] of Object.entries(doc.placed)) m.floor.set(Number((p as { netId?: number }).netId ?? k.replace(/^\D*/, '')), [p.recordId.toLowerCase(), p.count ?? 1, m.cell]);
}
async function total(a: Mover, b: Mover): Promise<Record<string, number>> {
  const x = await everywhere(a, IDS), y = await everywhere(b, IDS), out: Record<string, number> = {};
  for (const id of IDS) out[id] = Object.entries(x[id]!).reduce((n, [, v]) => n + v, 0) + Object.entries(y[id]!).reduce((n, [k, v]) => n + (k.startsWith('floor') ? 0 : v), 0);
  return out;
}
const SEED = Number(process.env.OMW_SEED ?? 101), RUNS = Number(process.env.OMW_RUNS ?? 4), STEPS = Number(process.env.OMW_STEPS ?? 16);
for (let s = SEED; s < SEED + RUNS; s++) test(`1500: two at one floor, seed ${s}`, async (t) => {
  const roll = dice(s), pick = <T>(l: readonly T[]): T => l[Math.floor(roll() * l.length)]!;
  const a = await start(t, 'Anna', RULES, BEFORE), b = new Mover(a.w, 'Berta', RULES), did: string[] = [];
  await b.first(BEFORE.pack.map((i) => ({ ...i })));
  await a.w.server.flush();
  const before = await total(a, b), hands = new Map<Mover, boolean>([[a, true], [b, true]]);
  const act = async (m: Mover, s: string): Promise<void> => { did.push(`${m.name[0]}: ${s}`); await play(t, m, s); };
  for (let i = 0; i < STEPS; i++) {
    const m = pick([a, b]), o = m === a ? b : a, r = roll();
    if (!hands.get(m)) { await act(m, `back ${pick(['token', 'login', 'new'])}`); hands.set(m, true); continue; }
    if (r < 0.3) { const id = pick(IDS), n = id === GOLD ? pick([1, 7, 100]) : 1; if (m.have(id) >= n) await act(m, `drop ${id} ${n}`); }
    else if (r < 0.65) { await look(m); if (m.floor.size) { const only = pick([...m.floor.keys()]); did.push(`${m.name[0]}: pick`); await m.pick({ net: only }); } }
    else if (r < 0.75) { await look(a); await look(b); const n = pick([...a.floor.keys()]); if (n !== undefined && hands.get(o)) { did.push('both pick'); await Promise.all([a.pick({ net: n }), b.pick({ net: n })]); } }
    else if (r < 0.85) await act(m, `left ${pick([0, 1, 2, 3])}`);
    else if (r < 0.95) { await act(m, 'lose'); hands.set(m, false); }
    else { await act(a, 'kill'); b.c.ws.terminate(); b.w = a.w; b.token = undefined; hands.set(a, false); hands.set(b, false); }
  }
  for (const m of [a, b]) { if (hands.get(m)) await act(m, 'lose'); await act(m, `back ${pick(['token', 'new'])}`); await act(m, 'declare'); }
  await settle(50);
  const after = await total(a, b), page = [a, b].map((m) => IDS.map((id) => [m.have(id), (m.rec()?.inventory ?? []).reduce((n, i) => n + (i.id === id ? i.n : 0), 0)]));
  a.c.close(); b.c.close();
  assert.deepEqual(after, before, did.join('; '));
  for (const p of page) for (const [h, r] of p) assert.equal(h, r, `page and record: ${did.join('; ')}`);
});
