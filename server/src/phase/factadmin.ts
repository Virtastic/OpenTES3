// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-277 (P15): STAFF VIEW AND RESET OF A CHARACTER'S WORLD FACTS.
//
// "The quest NPC is gone for me and I never killed him", "I killed the wrong person, reset my
// quest": a quest-caused change lives on the CHARACTER (facts.ts, PlayerDoc.facts), so the fix
// is a staff edit of that character's facts. This module is the logic; the command surface is
// `/facts` in core/admin.ts (Admin.exec: rank, outrank, plugin veto, one admin_audit row) and
// the dashboard's World facts panel on the Players page.
//
// EVERY WRITE GOES THROUGH phaseFacts.clear (server.ts changeFact), never the doc directly, so
// an ONLINE character's screen changes at once (the fact delta), the phase index and budget are
// re-derived and the peer is retagged / re-sent the cell. An OFFLINE character's doc is loaded
// into the player store first (the same load every reader goes through), cleared the same way,
// flushed now and released from the cache, so the next login reads the edit off disk.
//
// A party follower may be VIEWING another character's world (partyphase.ts). Staff always
// address the character's OWN facts; the listing says whose world they currently see, and a
// clear on a follower changes their own world only (they see it when they stop following).
//
// QUEST RESET. "Clear quest Q's facts" (also run by `/quest set|clear`, OT3-182) clears every
// fact on a ref some stage of Q can change: phase-refs.json lists the ref's stages, and
// phase-ref-effects.json lists an effect of Q targeting the ref's record id. SHARED REFS: a
// fact is KEPT when another quest whose stage the character's journal has reached also lists an
// effect of the same kind on that ref (the fact would have been produced anyway), and, for a
// `/quest set Q n`, when a stage of Q at or below n lists it. When the effect tables know no
// stage producing that kind of fact, the ref's phase-refs.json stages stand in.
//
// ESCORT WAITS (OT3-1063 finding 415). An escorted NPC left waiting follows its character again
// (escort.ts THE WAIT). Waiting in its home cell it has no fact at all, so every scope here also
// drops the waits it covers; a quest reset, those whose follow order is one of Q's stages (the
// tables' aifollow / aiescort), under the same shared-ref and `/quest set Q n` rules.
import type { CellFacts, Fact } from './facts';
import { layersOf, stack } from './layers';
import type { EffectTables } from './effectcheck';

export interface FactAdminDeps {
  /** The character's facts as the player store holds them now (undefined = not loaded / none). */
  facts(charId: string): Record<string, CellFacts> | undefined;
  /** Make sure the doc is in the store's cache (offline characters). False = no such character. */
  load(charId: string): Promise<boolean>;
  /** Offline only: write the doc now and drop it from the cache (the next login reads disk). */
  persist(charId: string): Promise<void>;
  /** server.ts phaseFacts.clear: the one fact write path. */
  clear(charId: string, cellKey: string, refKey: string): boolean;
  /** Finding 760: phaseFacts.set, for what stays on a ref when one quest's part is cleared. */
  set?(charId: string, cellKey: string, refKey: string, fact: Fact): boolean;
  /** Finding 415: the escorted NPCs that wait for the character (refKey -> home cell), and the drop of one. */
  waits?(charId: string): Record<string, { home: string }> | undefined;
  dropWait?(charId: string, refKey: string): void;
  /** The online, in-world session playing this character, if any. */
  online(charId: string): { name: string; charId: string; cellKey?: string } | undefined;
  /** Whose world the online character sees in a cell (partyphase.ts worldOf). */
  worldOf(charId: string, cellKey: string): string | undefined;
  /** A character's display name. */
  charName(charId: string): string | undefined;
  journal(charId: string): Record<string, number> | undefined;
  refId(cellKey: string, refKey: string): string | undefined;
  refStages(cellKey: string, refKey: string): readonly string[];
  effectTables(): EffectTables | undefined;
  questName?(questId: string): string | undefined;
  cellName?(cellKey: string): string | undefined;
  limits: { perCell: number; cells: number };
}

export interface FactRow { refKey: string; id?: string; name?: string; fact: Fact; stages: string[] }
export interface FactCell { cellKey: string; cellName?: string; facts: FactRow[] }
export interface FactListing {
  charId: string;
  name?: string;
  online: boolean;
  /** Online and seeing someone else's world in their current cell: whose. */
  viewing?: { charId: string; name?: string; cellKey: string };
  total: number;
  cellCount: number;
  limits: { perCell: number; cells: number };
  /** The fullest cell, for "cap usage". */
  maxInCell: number;
  cells: FactCell[];
  quests: { id: string; name?: string }[];
}

/** `left`: what other quests put on the ref, which stays (finding 760). */
export interface Removed { cellKey: string; refKey: string; fact: Fact; left?: Fact }
export interface WaitRow { cellKey: string; refKey: string }
export interface ClearResult { removed: Removed[]; kept: Removed[]; failed: Removed[]; /** Finding 415: escort waits dropped. */ waits: WaitRow[]; online: boolean; viewing?: FactListing['viewing'] }

export type Selector =
  | { scope: 'one'; cellKey: string; refKey: string }
  | { scope: 'cell'; cellKey: string }
  | { scope: 'all' }
  | { scope: 'quest'; questId: string; indexAfter?: number };

/** The effect-table ops that can produce each fact kind (capture.ts mapping). */
const FACT_OPS: Record<Fact['t'], string[]> = {
  dead: ['kill'], disabled: ['disable', 'delete'], enabled: ['enable'], moved: ['move'],
  lock: ['lock', 'unlock'], invDelta: ['additem', 'removeitem'],
  forked: [], // OT3-269: a fight in progress; no quest effect produces it
};
/** The effect-table ops that start an escort. */
const FOLLOW_OPS = ['aifollow', 'aiescort'];
const ALL_OPS = [...new Set(Object.values(FACT_OPS).flat())];

interface Producer { quest: string; index: number }

function parseStage(s: string): Producer | undefined {
  const at = s.lastIndexOf(':');
  const index = Number(s.slice(at + 1));
  return at > 0 && Number.isFinite(index) ? { quest: s.slice(0, at).toLowerCase(), index } : undefined;
}

export class FactAdmin {
  constructor(private readonly d: FactAdminDeps) {}

  /** The quest stages that could have produced this fact on this ref (sorted "quest:idx"). */
  stagesFor(cellKey: string, refKey: string, fact: Fact): string[] {
    return [...new Set(layersOf(fact).flatMap((f) => this.producers(cellKey, refKey, f)).map((p) => `${p.quest}:${p.index}`))].sort();
  }

  private producers(cellKey: string, refKey: string, fact: Fact): Producer[] {
    return this.producersOf(cellKey, refKey, FACT_OPS[fact.t] ?? []);
  }

  private producersOf(cellKey: string, refKey: string, ops: string[]): Producer[] {
    const id = this.d.refId(cellKey, refKey);
    const t = this.d.effectTables();
    const out: Producer[] = [];
    if (id && t) {
      for (const op of ops) {
        for (const l of t.byOpTarget.get(`${op}|${id}`) ?? []) if (l.quest !== undefined) out.push({ quest: l.quest, index: l.index! });
      }
    }
    if (out.length) return out;
    return this.d.refStages(cellKey, refKey).map(parseStage).filter((p): p is Producer => p !== undefined);
  }

  /** Can some stage of `questId` change this ref at all (any op)? */
  private questTouches(cellKey: string, refKey: string, questId: string): boolean {
    if (this.d.refStages(cellKey, refKey).some((s) => parseStage(s)?.quest === questId)) return true;
    const id = this.d.refId(cellKey, refKey);
    const t = this.d.effectTables();
    if (!id || !t) return false;
    return ALL_OPS.some((op) => (t.byOpTarget.get(`${op}|${id}`) ?? []).some((l) => l.quest === questId));
  }

  /** Is one of `ps` still behind the character once `sel`'s quest is reset? */
  private stillProduced(ps: Producer[], sel: { questId: string; indexAfter?: number }, journal: Map<string, number>): boolean {
    return ps.some((p) => p.quest === sel.questId
      ? sel.indexAfter !== undefined && sel.indexAfter >= p.index
      : (journal.get(p.quest) ?? -Infinity) >= p.index);
  }

  private journalOf(charId: string): Map<string, number> {
    return new Map(Object.entries(this.d.journal(charId) ?? {}).map(([q, i]) => [q.toLowerCase(), i]));
  }

  /** Finding 415: the escort waits a selector covers. */
  selectWaits(charId: string, sel: Selector): WaitRow[] {
    const journal = this.journalOf(charId);
    const out: WaitRow[] = [];
    for (const [refKey, w] of Object.entries(this.d.waits?.(charId) ?? {})) {
      if ((sel.scope === 'one' || sel.scope === 'cell') && w.home !== sel.cellKey) continue;
      if (sel.scope === 'one' && refKey !== sel.refKey) continue;
      if (sel.scope === 'quest') {
        const ps = this.producersOf(w.home, refKey, FOLLOW_OPS);
        if (!ps.some((p) => p.quest === sel.questId) || this.stillProduced(ps, sel, journal)) continue;
      }
      out.push({ cellKey: w.home, refKey });
    }
    return out;
  }

  private viewing(charId: string): FactListing['viewing'] {
    const p = this.d.online(charId);
    if (!p?.cellKey) return undefined;
    const w = this.d.worldOf(charId, p.cellKey);
    return w !== undefined && w !== charId ? { charId: w, name: this.d.charName(w), cellKey: p.cellKey } : undefined;
  }

  async list(charId: string): Promise<FactListing | undefined> {
    // Offline: read through the store's one door, then let go of the doc again (a cached copy
    // of an offline character can go stale if they play on another world process).
    const offline = this.d.online(charId) === undefined;
    if (offline && !(await this.d.load(charId))) return undefined;
    try { return this.listLoaded(charId); } finally { if (offline) await this.d.persist(charId); }
  }

  private listLoaded(charId: string): FactListing {
    const all = this.d.facts(charId) ?? {};
    const quests = new Set<string>();
    let total = 0, maxInCell = 0;
    const cells: FactCell[] = Object.keys(all).sort().map((cellKey) => {
      const rows = Object.keys(all[cellKey] ?? {}).sort().map((refKey): FactRow => {
        const fact = all[cellKey]![refKey]!;
        const id = this.d.refId(cellKey, refKey);
        const stages = this.stagesFor(cellKey, refKey, fact);
        for (const s of stages) quests.add(parseStage(s)!.quest);
        return { refKey, ...(id ? { id, name: id } : {}), fact, stages };
      });
      total += rows.length;
      maxInCell = Math.max(maxInCell, rows.length);
      const cellName = this.d.cellName?.(cellKey);
      return { cellKey, ...(cellName ? { cellName } : {}), facts: rows };
    });
    const online = this.d.online(charId) !== undefined;
    const viewing = this.viewing(charId);
    return {
      charId, name: this.d.charName(charId), online, ...(viewing ? { viewing } : {}),
      total, cellCount: cells.length, limits: this.d.limits, maxInCell, cells,
      quests: [...quests].sort().map((id) => ({ id, ...(this.d.questName?.(id) ? { name: this.d.questName(id) } : {}) })),
    };
  }

  /** Which of the character's facts a selector picks, and which of those the shared-ref rule keeps. */
  select(charId: string, sel: Selector): { pick: Removed[]; kept: Removed[] } {
    const all = this.d.facts(charId) ?? {};
    const pick: Removed[] = [];
    const kept: Removed[] = [];
    const journal = this.journalOf(charId);
    for (const cellKey of Object.keys(all).sort()) {
      if ((sel.scope === 'one' || sel.scope === 'cell') && cellKey !== sel.cellKey) continue;
      for (const refKey of Object.keys(all[cellKey] ?? {}).sort()) {
        if (sel.scope === 'one' && refKey !== sel.refKey) continue;
        const fact = all[cellKey]![refKey]!;
        const row = { cellKey, refKey, fact };
        if (sel.scope !== 'quest') { pick.push(row); continue; }
        if (!this.questTouches(cellKey, refKey, sel.questId)) continue;
        const layers = layersOf(fact);
        const stay = layers.filter((f) => this.stillProduced(this.producers(cellKey, refKey, f), sel, journal));
        if (stay.length === layers.length) { kept.push(row); continue; }
        const left = this.d.set ? stack(stay) : undefined;
        pick.push(left ? { cellKey, refKey, fact: stack(layers.filter((f) => !stay.includes(f)))!, left } : row);
      }
    }
    return { pick, kept };
  }

  /** Clears what `sel` picks, through the one fact write path; offline characters are loaded
   *  first and written + released after. */
  async clear(charId: string, sel: Selector): Promise<ClearResult | undefined> {
    const online = this.d.online(charId) !== undefined;
    if (!online && !(await this.d.load(charId))) return undefined;
    const { pick, kept } = this.select(charId, sel);
    const waits = this.selectWaits(charId, sel);
    const removed: Removed[] = [];
    const failed: Removed[] = [];
    for (const r of pick) ((r.left ? this.d.set!(charId, r.cellKey, r.refKey, r.left) : this.d.clear(charId, r.cellKey, r.refKey)) ? removed : failed).push(r);
    for (const w of waits) this.d.dropWait?.(charId, w.refKey);
    if (!online) await this.d.persist(charId);
    const viewing = this.viewing(charId);
    return { removed, kept, failed, waits, online, ...(viewing ? { viewing } : {}) };
  }
}

/** One line per fact, for the audit row and the console ("enough to undo by hand"). */
export function describeFact(fact: Fact): string {
  return layersOf(fact).reverse().map(describeLayer).join(' over ');
}
function describeLayer(f: Fact): string {
  switch (f.t) {
    case 'moved': return `moved to ${f.cell} @${f.pos.map((n) => Math.round(n)).join(',')}`;
    case 'lock': return f.level === 0 ? 'unlocked' : `lock ${f.level}`;
    case 'invDelta': return `items ${Object.entries(f.items).map(([k, v]) => `${k}${v >= 0 ? '+' : ''}${v}`).join(' ')}`;
    default: return f.t;
  }
}

// ------------------------------------------------------------------ the /facts command
export const FACTS_USAGE = '/facts <player|account|charKey> [clear <cellKey> <refKey> | clearcell <cellKey> | clearall | clearquest <questId>] -- <reason>';
const RESULT_JSON_CAP = 6000;

export interface FactsCommandCtx {
  admin: FactAdmin;
  /** Resolve a name / account / charKey; the refusal sentence when the actor may not act on them. */
  target(who: string): Promise<{ charId: string; label: string } | string>;
  /** Full detail for the log (the audit row is capped). */
  logCleared(fields: Record<string, unknown>): void;
}

/** Summarise a clear for the actor and the audit row: what came back, and the undo list. */
export function clearSummary(label: string, r: ClearResult, what: string): string {
  const lines = [r.removed.length
    ? `Cleared ${r.removed.length} fact${r.removed.length === 1 ? '' : 's'} (${what}) for ${label}${r.online ? ', live on their screen' : ', on disk for their next login'}:`
    : `No facts to clear (${what}) for ${label}.`];
  for (const x of r.removed.slice(0, 20)) lines.push(`  ${x.cellKey} ${x.refKey}: ${describeFact(x.fact)}`);
  if (r.removed.length > 20) lines.push(`  ...and ${r.removed.length - 20} more`);
  if (r.kept.length) lines.push(`Kept ${r.kept.length} another reached quest also produces: ${r.kept.map((x) => `${x.cellKey} ${x.refKey}`).join('; ').slice(0, 300)}`);
  if (r.failed.length) lines.push(`Could not clear ${r.failed.length}: ${r.failed.map((x) => `${x.cellKey} ${x.refKey}`).join('; ').slice(0, 300)}`);
  if (r.waits.length) lines.push(`${r.waits.length} escorted NPC${r.waits.length === 1 ? '' : 's'} left waiting will no longer follow them: ${r.waits.map((x) => `${x.cellKey} ${x.refKey}`).join('; ').slice(0, 300)}`);
  if (r.viewing) lines.push(`Note: ${label} is viewing ${r.viewing.name ?? r.viewing.charId}'s world in ${r.viewing.cellKey}; they see this change when they are back in their own.`);
  if (r.removed.length) {
    let undo = JSON.stringify(r.removed.map((x) => [x.cellKey, x.refKey, x.fact]));
    if (undo.length > RESULT_JSON_CAP) undo = `${undo.slice(0, RESULT_JSON_CAP)}... (truncated; full list in the admin.facts_cleared log line)`;
    lines.push(`undo: ${undo}`);
  }
  return lines.join('\n');
}

export async function runFactsCommand(ctx: FactsCommandCtx, actorName: string, args: string[]): Promise<string> {
  const who = args[0];
  if (!who) return `usage: ${FACTS_USAGE}`;
  const sep = args.indexOf('--');
  const head = sep < 0 ? args.slice(1) : args.slice(1, sep);
  const reason = sep < 0 ? '' : args.slice(sep + 1).join(' ').trim().slice(0, 256);
  const sub = (head[0] ?? 'list').toLowerCase();
  const rest = head.slice(1);
  let sel: Selector | undefined;
  let what = '';
  if (sub === 'list') {
    if (rest.length) return `usage: ${FACTS_USAGE}`;
  } else if (sub === 'clear' && rest.length >= 2) {
    const refKey = rest[rest.length - 1]!;
    const cellKey = rest.slice(0, -1).join(' ');
    sel = { scope: 'one', cellKey, refKey };
    what = `${cellKey} ${refKey}`;
  } else if (sub === 'clearcell' && rest.length >= 1) {
    sel = { scope: 'cell', cellKey: rest.join(' ') };
    what = `cell ${sel.cellKey}`;
  } else if (sub === 'clearall' && rest.length === 0) {
    sel = { scope: 'all' };
    what = 'all cells';
  } else if (sub === 'clearquest' && rest.length === 1) {
    sel = { scope: 'quest', questId: rest[0]!.toLowerCase() };
    what = `quest ${sel.questId}`;
  } else {
    return `usage: ${FACTS_USAGE}`;
  }
  if (sel && !reason) return `A reason is required: ${FACTS_USAGE}`;
  const t = await ctx.target(who);
  if (typeof t === 'string') return t;
  if (!sel) {
    const l = await ctx.admin.list(t.charId);
    if (!l) return `No character "${who}".`;
    const lines = [`${t.label}: ${l.total} fact${l.total === 1 ? '' : 's'} in ${l.cellCount} cell${l.cellCount === 1 ? '' : 's'}`
      + ` (caps ${l.limits.perCell}/cell, ${l.limits.cells} cells; fullest ${l.maxInCell})${l.online ? ', online' : ', offline'}.`];
    if (l.viewing) lines.push(`Viewing ${l.viewing.name ?? l.viewing.charId}'s world in ${l.viewing.cellKey}.`);
    for (const c of l.cells.slice(0, 30)) {
      lines.push(`${c.cellKey}:`);
      for (const f of c.facts.slice(0, 20)) lines.push(`  ${f.refKey}${f.id ? ` (${f.id})` : ''}: ${describeFact(f.fact)}${f.stages.length ? ` [${f.stages.join(', ')}]` : ''}`);
    }
    return lines.join('\n');
  }
  const r = await ctx.admin.clear(t.charId, sel);
  if (!r) return `No character "${who}".`;
  ctx.logCleared({ actor: actorName, target: t.charId, scope: sel.scope, what, reason,
    removed: r.removed, kept: r.kept.length, failed: r.failed.length, ...(r.waits.length ? { waits: r.waits } : {}), online: r.online });
  return clearSummary(t.label, r, what);
}
