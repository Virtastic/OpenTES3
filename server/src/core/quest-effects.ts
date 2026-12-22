// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-295: `/quest set <who> <Q> <n> effects` -- ALSO APPLY THE WORLD CHANGES OF Q's STAGES <= n
// as that character's facts, the way they would have been captured had the stages played out.
//
// Off by default (the plain `/quest set` only moves the journal, as it always has). The source
// is the scanner's phase-ref-effects.json (content-table effectTables): `stages["Q:i"]` lists
// {op, target record id}. What becomes a fact, and what is LEFT OUT and why:
//
//   kill                -> dead                      applied
//   disable / delete    -> disabled                  applied (an `enabled` fact goes back to the base)
//   unlock              -> lock{level: 0}            applied
//   enable              -> clears a `disabled` fact  only then: without one, the base state is not
//                                                    known here, and an `enabled` fact on a ref that
//                                                    is enabled anyway is a wrong fact
//   lock                left out: the table has no lock level
//   move                left out: the table has no destination
//   additem / removeitem left out: no counts in the table, and an item on the player's own
//                        inventory is not a world fact
//   ai / combat         left out: transient behaviour, never a fact (capture.ts)
//   anything under `unattributed` is never applied: no stage is known for it.
//
// TARGETS: an effect names a RECORD id; it applies to the ref phase-refs.json lists for that id
// whose `stages` include this "Q:i". None = skipped (no known ref); more than one = skipped
// (ambiguous: which guard?). ONE FACT PER REF, in stage order, with capture.ts's rank rule: a
// later effect never replaces a fact that outranks it (dead > disabled/enabled > moved > lock),
// so a stage that contradicts an earlier one (enable after kill) is skipped and reported.
// Writes go through phaseFacts (server.ts), so an online character sees them live; an offline
// one is loaded, written, flushed and released, as factadmin.ts does.
import type { CellFacts, Fact } from '../phase/facts';
import type { EffectTables } from '../phase/effectcheck';
import { layer, put, without, withLock } from '../phase/layers';

export interface PhaseRefRow { cellKey: string; refKey: string; stages: readonly string[] }

export interface QuestEffectsDeps {
  effectTables(): EffectTables | undefined;
  /** phase-refs.json rows whose record id is `id` (lowercase). */
  refsById(id: string): readonly PhaseRefRow[];
  facts(charId: string): Record<string, CellFacts> | undefined;
  load(charId: string): Promise<boolean>;
  persist(charId: string): Promise<void>;
  online(charId: string): boolean;
  set(charId: string, cellKey: string, refKey: string, fact: Fact): boolean;
  clear(charId: string, cellKey: string, refKey: string): boolean;
}

export interface Planned { cellKey: string; refKey: string; stage: string; op: string; target: string; fact?: Fact; was?: Fact }
export interface SkippedEffect { stage: string; op: string; target: string; why: string }
export interface QuestEffectsResult { set: Planned[]; cleared: Planned[]; failed: Planned[]; skipped: SkippedEffect[]; online: boolean }

const LEFT_OUT: Record<string, string> = {
  lock: 'lock level not in the tables', move: 'destination not in the tables',
  additem: 'inventory change, not a world fact', removeitem: 'inventory change, not a world fact',
  ai: 'transient behaviour', combat: 'transient behaviour',
};

/** Pure: what applying Q's stages <= index does to these facts. */
export function planQuestEffects(tables: EffectTables, refsById: QuestEffectsDeps['refsById'],
  facts: Record<string, CellFacts> | undefined, questId: string, index: number): { changes: Planned[]; skipped: SkippedEffect[] } {
  const q = questId.toLowerCase();
  const listed: { op: string; target: string; index: number }[] = [];
  for (const [k, ls] of tables.byOpTarget) {
    const bar = k.indexOf('|');
    for (const l of ls) if (l.quest === q && l.index !== undefined && l.index <= index) listed.push({ op: k.slice(0, bar), target: k.slice(bar + 1), index: l.index });
  }
  listed.sort((a, b) => a.index - b.index || a.op.localeCompare(b.op) || a.target.localeCompare(b.target));
  const skipped: SkippedEffect[] = [];
  const work = new Map<string, { cellKey: string; refKey: string; was?: Fact; now?: Fact; stage: string; op: string; target: string }>();
  for (const e of listed) {
    const stage = `${q}:${e.index}`;
    const skip = (why: string) => skipped.push({ stage, op: e.op, target: e.target, why });
    if (LEFT_OUT[e.op] || !['kill', 'disable', 'delete', 'enable', 'unlock'].includes(e.op)) { skip(LEFT_OUT[e.op] ?? 'not a fact kind'); continue; }
    const refs = refsById(e.target).filter((r) => r.stages.includes(stage));
    if (refs.length === 0) { skip('no phase-relevant ref lists this stage'); continue; }
    if (refs.length > 1) { skip(`ambiguous: ${refs.length} refs of this record list this stage`); continue; }
    const r = refs[0]!;
    const key = `${r.cellKey}|${r.refKey}`;
    let w = work.get(key);
    if (!w) {
      const was = facts?.[r.cellKey]?.[r.refKey];
      w = { cellKey: r.cellKey, refKey: r.refKey, was, now: was, stage, op: e.op, target: e.target };
      work.set(key, w);
    }
    const cur = w.now;
    let next: Fact | undefined;
    if (e.op === 'kill') next = { t: 'dead' };
    else if (e.op === 'disable' || e.op === 'delete') {
      if (cur?.t === 'dead' || cur?.t === 'disabled') { skip(cur.t === 'dead' ? 'already dead' : 'already disabled'); continue; }
      const own = layer(cur, 'enabled') !== undefined && !layer(cur, 'moved'); // finding 760
      next = own ? without(cur, 'enabled', 'forked') : put(without(cur, 'forked'), { t: 'disabled' });
    } else if (e.op === 'enable') {
      if (cur?.t !== 'disabled') { skip(cur?.t === 'dead' ? 'contradicts: the ref is dead' : 'base state unknown (no disabled fact to undo)'); continue; }
      next = without(cur, 'disabled');
    } else {
      if (cur?.t === 'dead') { skip('contradicts: a dead fact outranks it'); continue; }
      next = withLock(cur, 0);
    }
    w.now = next;
    w.stage = stage; w.op = e.op; w.target = e.target;
  }
  const same = (a?: Fact, b?: Fact) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const changes = [...work.values()].filter((w) => !same(w.was, w.now)).map((w) => ({
    cellKey: w.cellKey, refKey: w.refKey, stage: w.stage, op: w.op, target: w.target,
    ...(w.now ? { fact: w.now } : {}), ...(w.was ? { was: w.was } : {}),
  }));
  return { changes, skipped };
}

export class QuestEffects {
  constructor(private readonly d: QuestEffectsDeps) {}

  /** undefined = no effect tables on this world, or no such character. */
  async apply(charId: string, questId: string, index: number): Promise<QuestEffectsResult | undefined> {
    const tables = this.d.effectTables();
    if (!tables) return undefined;
    const online = this.d.online(charId);
    if (!online && !(await this.d.load(charId))) return undefined;
    try {
      const { changes, skipped } = planQuestEffects(tables, (id) => this.d.refsById(id), this.d.facts(charId), questId, index);
      const out: QuestEffectsResult = { set: [], cleared: [], failed: [], skipped, online };
      for (const c of changes) {
        const ok = c.fact ? this.d.set(charId, c.cellKey, c.refKey, c.fact) : this.d.clear(charId, c.cellKey, c.refKey);
        (ok ? (c.fact ? out.set : out.cleared) : out.failed).push(c);
      }
      return out;
    } finally {
      if (!online) await this.d.persist(charId);
    }
  }
}

const factText = (f?: Fact) => (!f ? 'no fact' : f.t === 'lock' ? (f.level === 0 ? 'unlocked' : `lock ${f.level}`) : f.t);

export function questEffectsSummary(label: string, r: QuestEffectsResult): string {
  const lines = [`World changes applied for ${label}${r.online ? ', live on their screen' : ', on disk for their next login'}: ${r.set.length} set, ${r.cleared.length} cleared.`];
  for (const c of r.set.slice(0, 20)) lines.push(`  set ${c.cellKey} ${c.refKey} (${c.target}): ${factText(c.fact)} [${c.stage} ${c.op}]`);
  for (const c of r.cleared.slice(0, 20)) lines.push(`  cleared ${c.cellKey} ${c.refKey} (${c.target}): was ${factText(c.was)} [${c.stage} ${c.op}]`);
  if (r.failed.length) lines.push(`Could not write ${r.failed.length}: ${r.failed.map((c) => `${c.cellKey} ${c.refKey}`).join('; ').slice(0, 300)}`);
  if (r.skipped.length) lines.push(`Skipped ${r.skipped.length}: ${r.skipped.slice(0, 10).map((s) => `${s.stage} ${s.op} ${s.target} (${s.why})`).join('; ')}${r.skipped.length > 10 ? '; ...' : ''}`);
  return lines.join('\n');
}
