// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-723: THE CLIENT'S ENGINE HOLDS THE CHARACTER'S VIEW OF EVERY REF A SCRIPT CAN ENABLE.
//
// World::enable records a script note (and so the client's ObjectEnabled) only when the ref WAS
// disabled on that engine. A returning character's engine never ran Startup (every session is a
// fresh --skip-menu engine), so a cell it has not loaded holds every ref at the content default,
// enabled, whatever the world's base or the character's own facts say. An Enable there changed
// nothing and was never reported. OT3-676/681/717 write the enables the server can judge from the
// tables (a stage's own result, a journal-only gate); a gate on a global, a day counter or a
// distance (ShrineBoethiah, the stronghold builds) cannot be judged here.
//
// So the engine is told the character's view instead (option (a) of OT3-681), for the phase refs
// some script Enables (phase-refs.json ops) in the cells the player does not see:
//   at join      PhaseView { full: true, cells: { cellKey: [refKey, ...] } }: the refs that are
//                OFF in their view (their own `disabled` fact, or no fact of theirs and a base
//                row that holds it disabled). The client loads each cell's store and disables
//                them (objects.lua MP_PhaseView), muted like every network apply.
//   on a change  PhaseView { cells: { cellKey: { refKey: bool } } }: a fact of theirs on such a
//                ref changed what they see, and their screen does not show that cell (one that it
//                shows gets the live delta: worldstate.pushFactDelta).
// Every engine-side Enable of such a ref is then a real change, and is reported as before.
// The cell state still governs a cell when it loads: it is built from the same view.
//
// Only the character's OWN facts (never a party anchor's or a stronghold host's: those views are
// per cell and follow the cell state), only human players (never the sim peer), never a chargen
// cell. A `moved` fact (the ref stands elsewhere: relocate.ts) and a `dead` one are left to the
// cell state; their refs are not listed.
import type { CellFacts, Fact } from './facts';
import { layer } from './layers';

export interface ViewMirrorDeps {
  /** cellKey -> the phase refs some script Enables (ContentTable.enableTargets). */
  targets(): ReadonlyMap<string, ReadonlySet<string>>;
  /** The world's base `enabled` rows of a cell (CellStore.peekEnabled). */
  baseOf(cellKey: string): Readonly<Record<string, boolean>> | undefined;
  /** OT3-794 (s716 on a8e57a07): a ref with no base row whose own script hides it on a fresh
   *  journal (EffectTables.baseSelfDisabled) is OFF in the base, as worldstate.ts baseOnOf reads
   *  it. Unset = none. */
  baseOffByDefault?(cellKey: string, refKey: string): boolean;
}

/** The base of one ref as the world reads it: its row, else OFF for a self-hidden record (OT3-794),
 *  else undefined (the content default). */
function baseOn(deps: ViewMirrorDeps, cellKey: string, refKey: string, rows: Readonly<Record<string, boolean>> | undefined): boolean | undefined {
  const row = rows?.[refKey];
  if (row !== undefined) return row;
  return deps.baseOffByDefault?.(cellKey, refKey) === true ? false : undefined;
}

/** What one ref is in a character's view: false = off, true = on, undefined = not mirrored
 *  (a moved or dead ref: the cell state's business). */
export function viewOf(fact: Fact | undefined, baseOn: boolean | undefined): boolean | undefined {
  if (fact?.t === 'disabled') return false;
  if (fact?.t === 'dead' || layer(fact, 'moved')) return undefined;
  if (layer(fact, 'enabled')) return true;
  return baseOn !== false; // no fact on its enabled state: the world's base, else the content default
}

/** Does the base decide how the ref stands (a gift or a lock says nothing about it)? */
const needsBase = (f: Fact | undefined): boolean => f === undefined
  || (f.t !== 'disabled' && f.t !== 'dead' && !layer(f, 'enabled') && !layer(f, 'moved'));

/** The full mirror: per cell, the refs OFF in this character's view. `skip(cellKey)`: a cell
 *  their screen shows now (its cell state covers it) or one never mirrored (chargen). */
export function mirrorFor(deps: ViewMirrorDeps, facts: Readonly<Record<string, CellFacts>> | undefined,
  skip: (cellKey: string) => boolean): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [cellKey, refs] of deps.targets()) {
    if (skip(cellKey)) continue;
    const own = facts?.[cellKey];
    let base: Readonly<Record<string, boolean>> | undefined;
    let baseRead = false;
    const off: string[] = [];
    for (const refKey of refs) {
      const fact = own?.[refKey];
      // Read the base only when some ref needs it, and only once per cell.
      const ask = needsBase(fact);
      if (ask && !baseRead) { base = deps.baseOf(cellKey); baseRead = true; }
      if (viewOf(fact, ask ? baseOn(deps, cellKey, refKey, base) : undefined) === false) off.push(refKey);
    }
    if (off.length > 0) out[cellKey] = off.sort();
  }
  return out;
}

/** A fact of the character on (cellKey, refKey) went from `before` to `after`: the new view when
 *  the ref is mirrored and its view changed, else undefined (nothing to send). */
export function mirrorDelta(deps: ViewMirrorDeps, cellKey: string, refKey: string,
  before: Fact | undefined, after: Fact | undefined): boolean | undefined {
  if (deps.targets().get(cellKey)?.has(refKey) !== true) return undefined;
  const base = needsBase(before) || needsBase(after) ? baseOn(deps, cellKey, refKey, deps.baseOf(cellKey)) : undefined;
  const was = viewOf(before, base), now = viewOf(after, base);
  if (now === undefined || now === was) return undefined;
  return now;
}

/** Finding 117 (OT3-1580): the character's OWN object locals that some client-class script reads
 *  from another object (member-reads.json: Therdon2Script at the smithy reads Therdon's `change`,
 *  filed under the tavern). A character's locals reach their engine only with the cell they are
 *  filed under (worldstate.ts cellStateBody), so after a relog that script read 0 until the other
 *  cell loaded, and hid or showed its ref the wrong way. These go out with the full PhaseView
 *  (`members`): cellKey -> refKey -> local -> value; the client loads the cell's store and sets them
 *  as a replay (objects.lua). `reads(refKey)`: the locals read across objects (undefined = none).
 *  `skip(cellKey)`: a cell whose state the player gets anyway (shown now, chargen). Bounded. */
// Finding 1415: more than one character may keep (quests.ts MAX_CHAR_MEMBER_VARS, 4000), or whatever they did last starts
// from zero again and one object gets half a memory. The retail files: 723 objects, 2,024 values, 47 KB if all were filed.
export const MAX_MEMBER_REPLAY = 4096;
export function memberReplay(own: Readonly<Record<string, Record<string, Record<string, number>>>> | undefined,
  reads: (refKey: string) => ReadonlySet<string> | undefined, skip: (cellKey: string) => boolean,
  menuWait?: (cellKey: string, refKey: string, name: string, value: number) => boolean): Record<string, Record<string, Record<string, number>>> {
  const out: Record<string, Record<string, Record<string, number>>> = {};
  let n = 0;
  for (const [cellKey, refs] of Object.entries(own ?? {})) {
    if (skip(cellKey)) continue;
    for (const [refKey, vars] of Object.entries(refs ?? {})) {
      const want = reads(refKey);
      if (!want) continue;
      for (const [name, value] of Object.entries(vars ?? {})) {
        if (!want.has(name.toLowerCase()) || typeof value !== 'number' || n >= MAX_MEMBER_REPLAY) continue;
        if (menuWait?.(cellKey, refKey, name, value) === true) continue; // finding 171
        ((out[cellKey] ??= {})[refKey] ??= {})[name] = value;
        n++;
      }
    }
  }
  return out;
}

/** OT3-1063 (finding 171): a character's own locals in one cell, less the values that only mean
 *  "this object's MessageBox is waiting" (a shrine's QuestionState 10/20 filed before the fix):
 *  replayed onto a fresh engine they leave the script polling an answer that never comes. */
export function withoutMenuWaits(cellKey: string, refs: Record<string, Record<string, number>> | undefined,
  menuWait: (cellKey: string, refKey: string, name: string, value: number) => boolean): Record<string, Record<string, number>> | undefined {
  if (!refs) return refs;
  let out: Record<string, Record<string, number>> | undefined;
  for (const [refKey, vars] of Object.entries(refs)) {
    for (const [name, value] of Object.entries(vars ?? {})) {
      if (typeof value !== 'number' || !menuWait(cellKey, refKey, name, value)) continue;
      out ??= { ...refs };
      const kept = { ...(out[refKey] ?? {}) };
      delete kept[name];
      out[refKey] = kept;
    }
  }
  return out ?? refs;
}
