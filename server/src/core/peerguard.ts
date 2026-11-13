// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-391: THE RECORD-ID ALLOWLIST ON THE SERVER-TO-PEER PATH. The sim peer looks up every record
// id the server hands it (an avatar's equipment and pack, its race and class, the spells on it,
// the weapon of a relayed hit, a quest spawn) in the engine's ESM store. A missing or malformed
// id there is the class of input that crashed the peer by accident on 2026-11-12, and one peer
// crash stops the whole region. Each handler already bounds its own fields (length, type); this
// is the one place where every peer-bound id is checked against the content the world runs:
//
//  - MALFORMED (not a string, empty, longer than any record id, or holding control characters):
//    never forwarded, whatever the mode (only 'off' passes it). No content defines such an id.
//  - UNKNOWN (well formed, but the content table does not list it): counted and logged in
//    'observe' (the default, DECISIONS-V2 OT3-421: observe until a playtest shows no false
//    refusals), left out in 'enforce'.
//
// "Left out" is per element where the id sits in a list (a slot, a pack entry, a spell), so an
// avatar loses the one unknown glove, never its look; a required scalar (a quest spawn's record,
// an appearance's race or class) drops the message. A list that was a 1..n sequence stays one:
// the peer's Lua walks it with ipairs and would stop at a hole.
//
// Ids the engine or this world mints itself ("$dynamic3", "Generated:0x1", mp_<kind>_<n>) are as
// known as content ids; the deps decide that (server.ts wires the same knownItem the inventory
// check uses). test/peerfuzz.test.ts drives the client-facing handlers with mutated messages and
// checks what reaches a peer stand-in against peerIdProblems below.

import { log } from '../log';
import { metrics } from '../metrics';
import { jsToL, type JsLike, type LTable, type LValue } from '../proto/lser';
import type { Peer } from './players';

export type PeerIdCheckMode = 'off' | 'observe' | 'enforce';
/** What an id names. 'ref' = only its shape is checked (body parts, birthsigns, actors: the
 *  content table does not list them). 'magic' = a spell or an item (a potion's active effect). */
export type IdKind = 'item' | 'spell' | 'magic' | 'race' | 'class' | 'ref';

export interface PeerGuardDeps {
  mode: PeerIdCheckMode;
  isKnownItem(id: string): boolean;
  isKnownSpell(id: string): boolean;
  /** undefined = no table section (unchecked). */
  knownRace?(id: string): boolean | undefined;
  knownClass?(id: string): boolean | undefined;
}

interface Rule {
  /** Keys from the body root; '*' = every entry of that table. */
  path: readonly string[];
  kind: IdKind;
  /** A bad scalar drops the whole message (true) or only that field (false). '*' entries are
   *  always removed one by one. */
  required?: boolean;
  /** Skip the rule when the body has this key (a custom class carries its classSpec). */
  unless?: string;
}

/** The peer-bound events that carry record ids, and where. Exported for the fuzz test. */
export const PEER_ID_RULES: Readonly<Record<string, readonly Rule[]>> = {
  PlayerEquipment: [{ path: ['slots', '*'], kind: 'item' }],
  PlayerAppearance: [
    { path: ['race'], kind: 'race', required: true },
    { path: ['class'], kind: 'class', required: true, unless: 'classSpec' },
    { path: ['head'], kind: 'ref', required: true },
    { path: ['hair'], kind: 'ref' },
    { path: ['birthsign'], kind: 'ref' },
    { path: ['vampireSpell'], kind: 'spell' },
  ],
  CombatHit: [{ path: ['weaponId'], kind: 'item' }, { path: ['ammoId'], kind: 'item' }],
  CombatSpellHit: [{ path: ['spellId'], kind: 'magic', required: true }],
  AvatarActiveSpells: [{ path: ['add', '*', 'id'], kind: 'magic' }, { path: ['remove', '*', 'id'], kind: 'ref' }],
  AvatarState: [{ path: ['spells', '*'], kind: 'spell' }, { path: ['inventory', '*', 'id'], kind: 'item' }],
  QuestSpawn: [{ path: ['recordId'], kind: 'ref', required: true }],
};

/** Longest id accepted anywhere (handlers cap at 64; a mod's id is at most 32 in the ESM). */
export const MAX_PEER_RECORD_ID = 64;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

export function malformedId(v: unknown): boolean {
  return typeof v !== 'string' || v.length === 0 || v.length > MAX_PEER_RECORD_ID || CONTROL.test(v);
}

function known(deps: PeerGuardDeps, kind: IdKind, id: string): boolean {
  switch (kind) {
    case 'item': return deps.isKnownItem(id);
    case 'spell': return deps.isKnownSpell(id);
    case 'magic': return deps.isKnownSpell(id) || deps.isKnownItem(id);
    case 'race': return deps.knownRace?.(id) !== false;
    case 'class': return deps.knownClass?.(id) !== false;
    case 'ref': return true;
  }
}

export interface IdProblem { field: string; id: string; why: 'malformed' | 'unknown' }

const asTable = (v: LValue | undefined): LTable | undefined => (v instanceof Map ? v : undefined);
const isSequence = (t: LTable): boolean => { let i = 1; for (const k of t.keys()) if (k !== i++) return false; return true; };
// jsToL hands nested Maps through as they are, and one body object is often sent to several
// receivers (relayToViewers): the guard edits a copy, never the caller's tables.
function cloneL(v: LValue): LValue {
  if (!(v instanceof Map)) return v;
  const t: LTable = new Map();
  for (const [k, x] of v) t.set(k, cloneL(x));
  return t;
}
function renumber(t: LTable): void {
  const vals = [...t.values()];
  t.clear();
  vals.forEach((v, i) => t.set(i + 1, v));
}

/** Walks one rule over `root`, calling `bad` for each id that fails; `bad` returns true to remove
 *  it. Returns false when a required scalar failed and was removed (drop the message). */
function walk(root: LTable, rule: Rule, deps: PeerGuardDeps, onBad: (p: IdProblem) => boolean): boolean {
  if (rule.unless && root.has(rule.unless)) return true;
  const visit = (t: LTable, depth: number, field: string): boolean | 'remove' => {
    const key = rule.path[depth]!;
    const last = depth === rule.path.length - 1;
    if (key === '*') {
      const seq = isSequence(t);
      let removed = false;
      for (const [k, v] of [...t]) {
        let gone = false;
        if (last) {
          const p = problemOf(v, `${field}[${String(k)}]`);
          gone = p !== undefined && onBad(p);
        } else {
          const sub = asTable(v);
          gone = sub !== undefined && visit(sub, depth + 1, `${field}[${String(k)}]`) === 'remove';
        }
        if (gone) { t.delete(k); removed = true; }
      }
      if (removed && seq) renumber(t);
      return true;
    }
    if (!t.has(key)) return true;
    const v = t.get(key);
    const name = field ? `${field}.${key}` : key;
    if (last) {
      const p = problemOf(v, name);
      if (p === undefined || !onBad(p)) return true;
      // Inside a list entry (add[*].id): the entry goes. At the root: a required id drops the
      // message, an optional one loses just the field.
      if (depth > 0) return 'remove';
      if (rule.required) return false;
      t.delete(key);
      return true;
    }
    const sub = asTable(v);
    return sub ? visit(sub, depth + 1, name) : true;
  };
  const problemOf = (v: LValue | undefined, field: string): IdProblem | undefined => {
    if (malformedId(v)) return { field, id: typeof v === 'string' ? v.slice(0, 80) : typeof v, why: 'malformed' };
    return known(deps, rule.kind, v as string) ? undefined : { field, id: v as string, why: 'unknown' };
  };
  return visit(root, 0, '') !== false;
}

/** Every id problem in a peer-bound event, without changing it (the fuzz test's oracle). */
export function peerIdProblems(name: string, body: JsLike, deps: PeerGuardDeps): IdProblem[] {
  const rules = PEER_ID_RULES[name];
  const root = rules ? asTable(jsToL(body)) : undefined;
  if (!rules || !root) return [];
  const out: IdProblem[] = [];
  for (const rule of rules) walk(root, rule, deps, (p) => { out.push(p); return false; });
  return out;
}

const LOGGED_CAP = 512;

export class PeerGuard {
  private readonly logged = new Set<string>();
  constructor(private readonly deps: PeerGuardDeps) {}

  /** The body to send (possibly with bad ids left out), or undefined = drop the message. */
  filter(name: string, body: JsLike): JsLike | undefined {
    const rules = PEER_ID_RULES[name];
    if (!rules || this.deps.mode === 'off') return body;
    let root: LTable | undefined;
    try { const l = jsToL(body); root = asTable(l instanceof Map ? cloneL(l) : l); } catch { return body; } // the encoder reports its own errors
    if (!root) return body;
    const enforce = this.deps.mode === 'enforce';
    for (const rule of rules) {
      const kept = walk(root, rule, this.deps, (p) => {
        const act = p.why === 'malformed' || enforce;
        metrics.wireChecks.inc({ check: 'peer_record_id', result: act ? 'refused' : 'observed' });
        const key = `${name}|${p.why}|${p.id}`;
        if (this.logged.size < LOGGED_CAP && !this.logged.has(key)) {
          this.logged.add(key);
          log(act ? 'warn' : 'info', 'peer.record_id', { event: name, field: p.field, id: p.id, why: p.why,
            action: act ? 'left out of what the peer gets' : 'observed (limits.peerRecordIdCheck = observe)' });
        }
        return act;
      });
      if (!kept) return undefined;
    }
    return root;
  }

  /** Route a sim peer's outbound events through filter(). */
  wrap(peer: Peer): Peer {
    const sendEvent = peer.sendEvent.bind(peer);
    peer.sendEvent = (name, body) => {
      const out = this.filter(name, body);
      if (out !== undefined) sendEvent(name, out);
    };
    return peer;
  }
}
