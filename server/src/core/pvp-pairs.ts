// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// ONE RULE FOR EVERY PLAYER-VS-PLAYER BLOW. The pvp plugin (onPlayerHit) decides relayed
// spells on the server; melee, arrows, thrown weapons, on-strike enchantments, summons and
// followers are resolved NATIVELY on the sim peer, which used to check only the world-wide
// rules.pvp switch. So the server asks the same plugin, per ordered pair of players in the
// world, "may A hurt B right now?" and pushes the answer to every peer as PvpPairs. The peer
// refuses any avatar->avatar damage whose pair is not listed. Default deny: a pair the peer
// has not been told about (an older server, a fresh peer) cannot hurt.
// Sent on every simPeer pass (2 s, always the whole table: a restarted or new peer is resynced by
// the next one), on a peer's hello, and at once when a duel or a flag changes. OT3-525: the table
// is kept between pushes and only the pairs whose inputs moved are re-asked (PvpPairsTable).

/** The `name` the pvp plugin sees for these questions: it must not log a refusal per pair. */
export const PVP_POLICY_EVENT = 'policy';

/** {victimId: [attackerIds that may hurt them]}; victims nobody may hurt are left out. `pt`
 *  (OT3-1063 finding 018): {playerId: partyId} for the players in a party, so the peer can tell a
 *  friend's stray blow on a party member's companion from an assault (mwmp/friendlyfire.hpp). */
export type PvpPairsBody = { v: Record<string, number[]>; pt?: Record<string, number> };

/** OT3-1063 (finding 018): the party id of each listed player who is in a party. */
export function partyTable(ids: readonly number[], partyOf: (id: number) => number | undefined): Record<string, number> {
  const pt: Record<string, number> = {};
  for (const id of ids) {
    const party = partyOf(id);
    if (typeof party === 'number' && Number.isInteger(party) && party > 0) pt[String(id)] = party;
  }
  return pt;
}

/** `near` (OT3-509): the attackers worth asking about for a victim (those in view of them); absent =
 *  every id. Without it the table is every ordered pair in the world. */
export function pvpPairs(ids: readonly number[], allow: (attackerId: number, victimId: number) => boolean,
  near?: (victimId: number) => readonly number[]): PvpPairsBody {
  const v: Record<string, number[]> = {};
  for (const victim of ids) {
    for (const attacker of near ? near(victim) : ids) {
      if (attacker === victim || !allow(attacker, victim)) continue;
      (v[String(victim)] ??= []).push(attacker);
    }
  }
  return { v };
}

/** OT3-525: every input the peers' rule reads, per player (see pvpRule). The pvp builtin's answer
 *  for (a, v) is a function of these for a and v plus the world's rules, nothing else -- which is
 *  what lets PvpPairsTable.sync re-ask only the players whose inputs moved. */
export interface PvpRuleInputs {
  /** The plugin's answer (hooks.playerHit with PVP_POLICY_EVENT); false for an unknown attacker. */
  hit(attackerId: number, victimId: number): boolean;
  /** Downed or revive-protected (downed.ts): no blow by or on them. */
  untouchable(id: number): boolean;
  /** Busy, away or arriving (busy.ts pvpShielded): nobody may hurt them. */
  shielded(id: number): boolean;
  /** What the pvp builtin reads per player through PluginApi. */
  cellOf(id: number): string | undefined;
  levelOf(id: number): number;
  partyOf(id: number): number | undefined;
  /** Duel partner and whether it is still running, the flag (pvp-consent.ts stateKey). */
  consentKey(id: number): string;
  /** The world-wide inputs ([rules] pvp, duels, pvpZone, safeCells, the shield switch). */
  rules(): readonly unknown[];
}

/** The rule the table is built from, and the two keys that say when an answer may have moved. */
export function pvpRule(i: PvpRuleInputs): {
  allow: (attackerId: number, victimId: number) => boolean;
  sigOf: (id: number) => string;
  global: () => string;
} {
  return {
    // integration (OT3-278 x OT3-294): the relayed path (combat.ts) refuses a hit by or on a
    // downed/revive-protected player; the peer's native blows obey the same rule through this table.
    // integration (OT3-278 presence x combat): a busy, away or ARRIVING target is shielded on the
    // relayed path (combat.ts pvpShielded); a weapon blow decided on the peer obeys it here.
    allow: (a, v) => !i.untouchable(a) && !i.untouchable(v) && !i.shielded(v) && i.hit(a, v),
    sigOf: (id) => `${i.cellOf(id) ?? ''}\u0001${i.levelOf(id)}\u0001${i.partyOf(id) ?? ''}\u0001${i.consentKey(id)}\u0001${i.untouchable(id) ? 1 : 0}${i.shielded(id) ? 1 : 0}`,
    global: () => JSON.stringify(i.rules()),
  };
}

/** Finding 977: whom each player may hurt, for their own game: a spell flies there, and passes everybody
 *  else. Only what changed since that player was last told; a new session is told nothing until
 *  somebody may be hurt. Keyed by the session's object, because its number is given out again. */
export class OwnPairs<P extends { id: number }> {
  private readonly told = new WeakMap<P, string>();
  changed(players: Iterable<P>, body: PvpPairsBody): [P, PvpPairsBody][] {
    const mine = new Map<number, number[]>();
    for (const [victim, attackers] of Object.entries(body.v)) {
      for (const a of attackers) { const l = mine.get(a); if (l) l.push(Number(victim)); else mine.set(a, [Number(victim)]); }
    }
    const out: [P, PvpPairsBody][] = [];
    for (const p of players) {
      const list = (mine.get(p.id) ?? []).sort((a, b) => a - b);
      const key = list.join();
      if (key === (this.told.get(p) ?? '')) continue;
      this.told.set(p, key);
      out.push([p, { v: Object.fromEntries(list.map((victim) => [String(victim), [p.id]])) }]);
    }
    return out;
  }
}

/** One pair the slow reconcile found out of step: `allowed` is the plugin's answer now. */
export type PvpDrift = { attacker: number; victim: number; allowed: boolean };

/** OT3-525: the last table pushed, kept so a push re-asks the plugin only about pairs whose inputs
 *  moved. `moved` (a human's cell change) re-asks the mover's pairs; `sync` (the 2 s pass, a peer's
 *  hello, a duel / flag / busy edge) re-asks the pairs of every player whose input key (pvpRule
 *  sigOf: cell, level, party, consent, downed, shield) changed since the table last saw them, and of
 *  every player who joined; it drops those who left. A pair neither of whose players changed keeps
 *  its answer: its visibility (the 3x3) reads only the two cells, and the plugin only the two
 *  players' inputs and the world's rules (a rules change rebuilds everything). So the table equals
 *  a full rebuild at every push, for ~2 x (changed players) x (their view) plugin calls instead of
 *  every in-view pair (~35,000 at 500 players, gate 08, ~65 ms every 2 s). A slow reconcile
 *  (`reconcileSlices`) re-asks 1/n of the victims each pass against a fresh answer, fixes and
 *  reports any drift (an input the key missed). */
export class PvpPairsTable {
  /** victim -> attackers who may hurt them; attacker -> victims they may hurt (the reverse). */
  private byVictim = new Map<number, Set<number>>();
  private byAttacker = new Map<number, Set<number>>();
  /** id -> its input key when its pairs were last asked (sync); the rules key of the last full. */
  private sig = new Map<number, string>();
  private rulesKey: string | undefined;
  private cursor = 0;
  /** Plugin calls made since construction (tests, the bench). */
  asked = 0;
  /** Players whose pairs the last sync re-asked; pairs the last reconcile found wrong (fixed). */
  lastDirty = 0;
  lastDrift: PvpDrift[] = [];

  private add(attacker: number, victim: number): void {
    let a = this.byVictim.get(victim);
    if (!a) this.byVictim.set(victim, (a = new Set()));
    a.add(attacker);
    let v = this.byAttacker.get(attacker);
    if (!v) this.byAttacker.set(attacker, (v = new Set()));
    v.add(victim);
  }

  private remove(attacker: number, victim: number): void {
    this.byVictim.get(victim)?.delete(attacker);
    this.byAttacker.get(attacker)?.delete(victim);
  }

  /** Drops every pair `id` is in, either way. */
  forget(id: number): void {
    for (const a of this.byVictim.get(id) ?? []) this.byAttacker.get(a)?.delete(id);
    for (const v of this.byAttacker.get(id) ?? []) this.byVictim.get(v)?.delete(id);
    this.byVictim.delete(id);
    this.byAttacker.delete(id);
  }

  /** The whole table, as pvpPairs builds it (and kept). `sigOf`/`rules`: remembered for sync. */
  full(ids: readonly number[], allow: (attackerId: number, victimId: number) => boolean,
    near: (victimId: number) => readonly number[], sigOf?: (id: number) => string, rules?: string): PvpPairsBody {
    this.byVictim.clear();
    this.byAttacker.clear();
    this.sig.clear();
    const body = pvpPairs(ids, (a, v) => { this.asked++; return allow(a, v); }, near);
    for (const [victim, attackers] of Object.entries(body.v)) for (const a of attackers) this.add(a, Number(victim));
    if (sigOf) for (const id of ids) this.sig.set(id, sigOf(id));
    this.rulesKey = sigOf ? rules : undefined;
    this.lastDirty = ids.length;
    this.lastDrift = [];
    return body;
  }

  /** `mover` changed cell: its pairs are re-asked against who is in view of it now (`near` is
   *  symmetric: the 3x3), every other pair kept. `live` filters out anyone who left the world
   *  since the last full table. Returns the table to push. */
  moved(mover: number, allow: (attackerId: number, victimId: number) => boolean,
    near: (victimId: number) => readonly number[], live: (id: number) => boolean,
    sigOf?: (id: number) => string): PvpPairsBody {
    this.forget(mover);
    this.askAround(mover, allow, near, undefined);
    // Asked with its inputs as they are now: the next sync need not ask them again.
    if (sigOf && this.sig.has(mover)) this.sig.set(mover, sigOf(mover));
    return this.body(live);
  }

  /** The table as a full rebuild would make it now (`ids`: every player in the world; `near` must
   *  be symmetric and name only `ids`), re-asking only what changed (class comment).
   *  `reconcileSlices` > 0: also re-ask that fraction of the victims from scratch (lastDrift). */
  sync(ids: readonly number[], allow: (attackerId: number, victimId: number) => boolean,
    near: (victimId: number) => readonly number[], sigOf: (id: number) => string, rules: string,
    reconcileSlices = 0): PvpPairsBody {
    if (this.rulesKey === undefined || rules !== this.rulesKey) return this.full(ids, allow, near, sigOf, rules);
    const here = new Set(ids);
    // Gone since the last push (a pair can also have come from `moved` before any sync saw them).
    for (const m of [this.sig, this.byVictim, this.byAttacker]) {
      for (const id of [...m.keys()]) if (!here.has(id)) { this.forget(id); this.sig.delete(id); }
    }
    const dirty: number[] = [];
    for (const id of ids) {
      const s = sigOf(id);
      if (this.sig.get(id) !== s) { this.sig.set(id, s); dirty.push(id); }
    }
    for (const id of dirty) this.forget(id);
    // A pair of two changed players is asked once: by whichever is visited first.
    const done = new Set<number>();
    for (const id of dirty) { this.askAround(id, allow, near, done); done.add(id); }
    this.lastDirty = dirty.length;
    this.lastDrift = reconcileSlices > 0 && ids.length > 0 ? this.reconcile(ids, allow, near, reconcileSlices) : [];
    return this.body(undefined);
  }

  /** Both directions of every pair `id` is in view with, minus those already settled (`skip`). */
  private askAround(id: number, allow: (attackerId: number, victimId: number) => boolean,
    near: (victimId: number) => readonly number[], skip: Set<number> | undefined): void {
    for (const q of near(id)) {
      if (q === id || skip?.has(q)) continue;
      this.asked++;
      if (allow(q, id)) this.add(q, id);
      this.asked++;
      if (allow(id, q)) this.add(id, q);
    }
  }

  /** The safety net: the next 1/slices of `ids` as victims, every attacker in view of them asked
   *  afresh and compared with the table; any difference is fixed and returned. */
  private reconcile(ids: readonly number[], allow: (attackerId: number, victimId: number) => boolean,
    near: (victimId: number) => readonly number[], slices: number): PvpDrift[] {
    const drift: PvpDrift[] = [];
    const n = Math.min(ids.length, Math.ceil(ids.length / slices));
    if (this.cursor >= ids.length) this.cursor = 0;
    for (let k = 0; k < n; k++) {
      const v = ids[(this.cursor + k) % ids.length]!;
      const want = new Set<number>();
      for (const a of near(v)) {
        if (a === v) continue;
        this.asked++;
        if (allow(a, v)) want.add(a);
      }
      const have = this.byVictim.get(v);
      for (const a of [...(have ?? [])]) if (!want.has(a)) { this.remove(a, v); drift.push({ attacker: a, victim: v, allowed: false }); }
      for (const a of want) if (!have?.has(a)) { this.add(a, v); drift.push({ attacker: a, victim: v, allowed: true }); }
    }
    this.cursor = (this.cursor + n) % ids.length;
    return drift;
  }

  private body(live: ((id: number) => boolean) | undefined): PvpPairsBody {
    const v: Record<string, number[]> = {};
    for (const [victim, attackers] of this.byVictim) {
      if (live && !live(victim)) continue;
      const list: number[] = [];
      for (const a of attackers) if (!live || live(a)) list.push(a);
      if (list.length) v[String(victim)] = list;
    }
    return { v };
  }
}
