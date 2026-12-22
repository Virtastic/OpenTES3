// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-900: AN ASH VAMPIRE'S DEATH WEAKENS DAGOTH UR FOR THE CHARACTERS WHO OWN THAT DEATH.
//
// Morrowind.esm's `ashvampire` (on the seven ash vampires: Dagoth Uthol, Odros, Vemyn, Endus,
// Tureynul, Gilvoth, Araynys) runs, on OnDeath, "dagoth_ur_1"->ModStrength -5 / ModWillpower -5 /
// ModSpeed -5 / ModHealth -50 / ModFatigue -50 / ModMagicka -250, and the same on dagoth_ur_2. In
// one player's game that is "each vampire you kill makes YOUR Dagoth Ur weaker". In the shared
// world the script ran on the sim peer (class table off: the peer runs client-class scripts), so
// every vampire death, anyone's, and every death again after its 2 h reset, took 5 points off the
// ONE shared Dagoth Ur for everyone, without limit; a client's copy only touched its own puppet.
//
// THE RULE (DECISIONS-V2 OT3-900):
//   - The peer no longer runs ashvampire ([sharing] peerClientScripts lists it); with the class
//     table on a client's order from it is dropped (scriptorders.ts 'server_computed'). Nothing
//     mods Dagoth Ur but this module.
//   - A character's weakening is derived from their FACTS, never accumulated on the actor: the
//     number of ash-vampire refs (the refs phase-refs.json lists for the records ashvampire is
//     attached to) on which they hold `dead`. A storied shared death files `dead` on its owners
//     (the fighters, their party: OT3-812 / OT3-292's attribution), a fork's death on the fork's
//     members. So each vampire counts once per character, and a bystander's count never moves.
//   - dagoth_ur_2 (Fight 100) fights in the SHARED world (fork.ts OT3-270): the one actor is set
//     to the weakening of the humans fighting him now (a blow in the last FIGHT_MS, the OT3-902
//     fighter set) -- the SMALLEST count among them, so no fighter faces a Dagoth Ur weaker than
//     their own story made him. Nobody fighting: unweakened. Re-sent on every fighter report (at
//     most once a minute per player) and once the fight lapses.
//   - dagoth_ur_1 (Fight 40) is fought in a FORK: the copy is weakened by the fork members' count
//     (again the smallest), carried on its variant row so a restarted peer stands it up the same.
//   - The weakening is an absolute offset from the record (steps x the per-vampire step), and the
//     actor's own script (companion.lua) keeps what it applied, so a repeat changes nothing and a
//     smaller count gives the points back.
// What each form takes: dagoth_ur_1 only the attributes (OpenMW ignores a remote ModHealth/
// ModFatigue/ModMagicka on dagoth_ur_1 outside the active cell -- statsextensions.cpp "Compensating
// for broken script" -- and no ash vampire shares his cell); dagoth_ur_2 the attributes and the
// dynamic stats (base and current, as ModHealth does). A fork's copy takes only the attributes:
// its bars are copied from the original (or the peer's last report of the copy), which already
// carry whatever they carry.
import type { ObjRef } from '../proto/ref';
import type { CellFacts } from '../phase/facts';
import { log } from '../log';

export const WEAKEN_SCRIPT = 'ashvampire';

export interface WeakenStep {
  attributes: Readonly<Record<string, number>>;
  dynamic?: Readonly<Record<string, number>>;
}

const ATTRS = { strength: -5, willpower: -5, speed: -5 } as const;
/** What one ash vampire's death does to each form (Morrowind.esm ashvampire, as OpenMW runs it). */
export const WEAKEN_TARGETS: ReadonlyMap<string, WeakenStep> = new Map<string, WeakenStep>([
  ['dagoth_ur_1', { attributes: ATTRS }],
  ['dagoth_ur_2', { attributes: ATTRS, dynamic: { health: -50, fatigue: -50, magicka: -250 } }],
]);

/** The offsets from the record an actor is held at (what the peer's companion.lua applies). */
export interface Weakening {
  steps: number;
  attributes: Record<string, number>;
  dynamic: Record<string, number>;
}

/** `steps` vampires' worth of `step`; the dynamic part only when `withDynamic`. */
export function weakeningOf(step: WeakenStep, steps: number, withDynamic = true): Weakening {
  const n = Math.max(0, Math.floor(steps));
  const attributes: Record<string, number> = {};
  const dynamic: Record<string, number> = {};
  for (const [k, v] of Object.entries(step.attributes)) attributes[k] = n === 0 ? 0 : v * n;
  if (withDynamic) for (const [k, v] of Object.entries(step.dynamic ?? {})) dynamic[k] = n === 0 ? 0 : v * n;
  return { steps: n, attributes, dynamic };
}

/** How many of `carriers` (`<lowercased cell>|<refKey>`) a character holds `dead` on. */
export function killsOf(facts: Readonly<Record<string, CellFacts>> | undefined, carriers: ReadonlySet<string>): number {
  if (!facts || carriers.size === 0) return 0;
  let n = 0;
  for (const [cell, refs] of Object.entries(facts)) {
    const lc = cell.toLowerCase();
    for (const [refKey, f] of Object.entries(refs ?? {})) if (f?.t === 'dead' && carriers.has(`${lc}|${refKey}`)) n++;
  }
  return n;
}

/** The count a fight runs on: the smallest among its fighters; nobody = 0. */
export function fightSteps(counts: readonly number[]): number {
  return counts.length === 0 ? 0 : Math.min(...counts);
}

export interface DeathWeakenDeps {
  /** `<lowercased cell>|<refKey>` of every ref whose record carries WEAKEN_SCRIPT (from the tables). */
  carriers(): ReadonlySet<string>;
  /** The character's facts (an online character's cached doc). */
  facts(charId: string): Readonly<Record<string, CellFacts>> | undefined;
  /** The record id of a content ref (phase-refs.json), lowercased. */
  recordOf(cellKey: string, refKey: string): string | undefined;
  /** The online humans (charIds) who landed a blow on the SHARED actor within `withinMs`. */
  fighters(cellKey: string, refKey: string, withinMs: number): string[];
  /** Hands the shared actor's weakening to the cell's holder. False = no peer holds it. */
  send(cellKey: string, ref: ObjRef, w: Weakening): boolean;
  schedule?(fn: () => void, ms: number): { cancel(): void };
}

interface SharedFight { cellKey: string; ref: ObjRef; step: WeakenStep; sent?: number; lapse?: { cancel(): void } }

export class DeathWeakens {
  /** A blow this recent makes a fighter (server.ts ORDER_FIGHT_MS: the peer reports once a minute). */
  static FIGHT_MS = 90_000;
  private static readonly MAX_FIGHTS = 64;
  private readonly fights = new Map<string, SharedFight>();

  constructor(private readonly deps: DeathWeakenDeps) {}

  /** Is this record one an ash vampire's death weakens? */
  static targets(recordId: string | undefined): boolean {
    return recordId !== undefined && WEAKEN_TARGETS.has(recordId.toLowerCase());
  }

  /** A character's ash vampire kills (their `dead` facts on the carriers). */
  killsOf(charId: string): number {
    return killsOf(this.deps.facts(charId), this.deps.carriers());
  }

  /** OT3-900: someone landed a blow on actor `ref` (quests.ts noteFought). Only the shared actor
   *  (no `vphase`) of a target record is weakened here; a fork's copy has its own on its row. */
  onFought(cellKey: string, ref: ObjRef, vphase?: string): void {
    if (vphase !== undefined) return;
    const rid = this.deps.recordOf(cellKey, ref.key);
    const step = rid === undefined ? undefined : WEAKEN_TARGETS.get(rid);
    if (!step) return;
    const key = `${cellKey.toLowerCase()}|${ref.key}`;
    let f = this.fights.get(key);
    if (!f) {
      if (this.fights.size >= DeathWeakens.MAX_FIGHTS) this.fights.delete(this.fights.keys().next().value!);
      f = { cellKey, ref, step };
      this.fights.set(key, f);
    }
    this.apply(key, f);
  }

  /** The weakening a fork's copy of `recordId` is stood up with (attributes only), for the fork's
   *  members; undefined = not a target, or nobody of them killed a vampire. */
  forVariant(recordId: string | undefined, members: readonly string[]): Weakening | undefined {
    const step = recordId === undefined ? undefined : WEAKEN_TARGETS.get(recordId.toLowerCase());
    if (!step) return undefined;
    const steps = fightSteps(members.map((c) => this.killsOf(c)));
    if (steps === 0) return undefined;
    log('info', 'phase.death_weaken', { recordId: recordId!.toLowerCase(), steps, members: members.length, variant: true });
    return weakeningOf(step, steps, false);
  }

  private apply(key: string, f: SharedFight): void {
    const fighters = this.deps.fighters(f.cellKey, f.ref.key, DeathWeakens.FIGHT_MS);
    const steps = fightSteps(fighters.map((c) => this.killsOf(c)));
    // Sent every time (a report is at most once a minute per player): the actor's script applies
    // only the difference, and a restarted or another peer holding the cell is brought level.
    const ok = this.deps.send(f.cellKey, f.ref, weakeningOf(f.step, steps));
    if (ok && f.sent !== steps) {
      log('info', 'phase.death_weaken', { cellKey: f.cellKey, ref: f.ref.key, steps, fighters: fighters.length });
    }
    if (ok) f.sent = steps;
    f.lapse?.cancel();
    delete f.lapse;
    if (fighters.length === 0) { this.fights.delete(key); return; }
    // The fight lapses without another report: the next check gives the points back (or keeps
    // the ones the remaining fighters own).
    if (this.deps.schedule) f.lapse = this.deps.schedule(() => { delete f.lapse; if (this.fights.get(key) === f) this.apply(key, f); }, DeathWeakens.FIGHT_MS + 1_000);
  }

  /** Shutdown / tests. */
  close(): void {
    for (const f of this.fights.values()) f.lapse?.cancel();
    this.fights.clear();
  }
}

/** The carrier set from the content table: every phase ref of a record WEAKEN_SCRIPT is attached to. */
export function weakenCarriers(attachedTo: ReadonlySet<string> | undefined,
  refsOf: (recordId: string) => readonly { cellKey: string; refKey: string }[]): Set<string> {
  const out = new Set<string>();
  for (const rid of attachedTo ?? []) for (const r of refsOf(rid)) out.add(`${r.cellKey.toLowerCase()}|${r.refKey}`);
  return out;
}
