// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M3 world persistence: per-cell delta docs at <dataDir>/world/cells/<enc(cellKey)>.json
// (in-memory canonical, write-behind: 45 s sweep + cell-empty flush + signals/close),
// plus the global netId counter in <dataDir>/world/global.json. netIds are never reused:
// the counter is reserved in blocks — disk always holds a CEILING, so a crash skips at
// most one block, it never hands out a duplicate.

import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { checkpoint, checkpointSoon, openDb, tx } from './sqlite';
import { contentIndexMap, remapRefKey, sameContentList } from '../proto/ref';
import type { CellGate } from '../core/hubcells';
import type { ItemStateDoc } from './playerstore';
import type { EscortOrder } from '../phase/walkend';
import { addStates, entryKey } from '../core/containerstates';

import type { StolenEntry } from '../core/stolen';
const CELL_MIGRATIONS = [
  {
    name: '001-world',
    up: (db: DatabaseSync) => {
      // cellKey is the KEY, not a filename. The JSON layout URL-encoded it into a path
      // ("seyda%20neen%2C%20census%20and%20excise%20office.json") purely because interior
      // names contain filesystem-hostile characters — a column has no such problem.
      db.exec(`CREATE TABLE cells (
        cellKey TEXT PRIMARY KEY,
        doc     TEXT NOT NULL
      )`);
      // Single-row table: the world's counters and shared state.
      db.exec(`CREATE TABLE world_global (
        id  INTEGER PRIMARY KEY CHECK (id = 1),
        doc TEXT NOT NULL
      )`);
    },
  },
  {
    // OT3-89: kill tallies get their own row per record (UPSERT), so a kill no longer
    // rewrites the whole world_global doc. Existing tallies are copied over; the old
    // doc.kills is left in place (never dropped) and simply no longer read.
    name: '002-kill-table',
    up: (db: DatabaseSync) => {
      db.exec('CREATE TABLE kill (ref_id TEXT PRIMARY KEY, n INTEGER NOT NULL)');
      db.exec(`INSERT OR IGNORE INTO kill (ref_id, n)
        SELECT j.key, j.value FROM world_global g, json_each(json_extract(g.doc, '$.kills')) j
        WHERE json_type(g.doc, '$.kills') = 'object' AND j.type = 'integer'`);
    },
  },
  {
    // OT3-278: the intent journal (persist/atomic.ts). A value moving between a cell doc (here)
    // and a character doc (players.db, another file) is recorded with the character's staged
    // write IN THE SAME TRANSACTION as the cell's, then applied to players.db, then deleted;
    // a row still here at boot is replayed.
    name: '003-intents',
    up: (db: DatabaseSync) => {
      db.exec('CREATE TABLE intent (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, why TEXT NOT NULL, players TEXT NOT NULL)');
    },
  },
  {
    // OT3-508: per-character pickups (OT3-165 `doc.taken`, refKey -> charIds) get one row per
    // (cell, ref, character). They are never pruned for idle characters (that would give a
    // returning character the pickup again), so inline they grew with every character that ever
    // looted the cell and writeKey rewrote all of it on every flush. In memory the doc still
    // carries `taken` (CellStore.get folds the rows back in); a flush writes the doc without it
    // and only the rows that changed (syncTaken).
    //
    // Reversible by restoring the backup `before` takes (world.db.pre-004-<ts>). ONE-WAY for a
    // code-only rollback, like 002-kill-table: an older build reads the stripped docs as nobody
    // having taken anything. A doc whose JSON still HAS `taken` (an older build wrote it since,
    // a tool) is merged with its rows at load (union) and stripped at its next write.
    name: '004-taken',
    before: (db: DatabaseSync, path: string) => {
      const n = (db.prepare("SELECT count(*) AS n FROM cells WHERE json_type(doc, '$.taken') IS NOT NULL").get() as { n: number }).n;
      if (!n || path === ':memory:') return;
      const file = `${path}.pre-004-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      db.prepare('VACUUM INTO ?').run(file);
      log('warn', 'world.migration_backup', { file, docsWithTaken: n,
        restore: 'stop the server, replace world.db with this file (delete world.db-wal/-shm), start an OLDER build' });
    },
    up: (db: DatabaseSync) => {
      const t0 = Date.now();
      db.exec('CREATE TABLE taken (cellKey TEXT NOT NULL, refKey TEXT NOT NULL, charId TEXT NOT NULL, PRIMARY KEY (cellKey, refKey, charId))');
      const moved = splitTakenSql(db);
      log('info', 'world.taken_split', { ...moved, ms: Date.now() - t0 });
    },
  },
  {
    // OT3-954: this world.db's identity. players.db is shared by every world; the redo records an
    // item move leaves there (persist/atomic.ts, cell_redo) are this file's, keyed by this id.
    name: '005-ident',
    up: (db: DatabaseSync) => {
      db.exec('CREATE TABLE ident (id INTEGER PRIMARY KEY CHECK (id = 1), world TEXT NOT NULL)');
      db.prepare('INSERT INTO ident (id, world) VALUES (1, ?)').run(randomUUID());
    },
  },
];

/** OT3-954: what commitWithIntent wrote for one cell -- the row and its pickup rows -- so
 *  persist/atomic.ts can redo it into world.db if a power cut takes the commit back. */
export type RedoCell = { key: string; doc: string; taken: string[] };

/** OT3-508: moves every cell doc's inline `taken` into taken rows (in SQL, no JSON parse in JS)
 *  and removes the key from the doc. Idempotent: rows already there are kept (a union). */
export function splitTakenSql(db: DatabaseSync): { docs: number; rows: number } {
  const rows = Number(db.prepare(`INSERT OR IGNORE INTO taken (cellKey, refKey, charId)
    SELECT c.cellKey, j.key, k.value FROM cells c, json_each(c.doc, '$.taken') j, json_each(j.value) k
    WHERE json_type(c.doc, '$.taken') = 'object' AND j.type = 'array' AND k.type = 'text'`).run().changes);
  const docs = Number(db.prepare(`UPDATE cells SET doc = json_remove(doc, '$.taken') WHERE json_type(doc, '$.taken') IS NOT NULL`).run().changes);
  return { docs, rows };
}

const TAKEN_SEP = '\u0000';

function hasTakenTable(db: DatabaseSync): boolean {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'taken'").get() !== undefined;
}

/** OT3-508: a cell's pickup rows, refKey -> charIds in the order they were taken. */
function readTakenRows(db: DatabaseSync, cellKey: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const r of db.prepare('SELECT refKey, charId FROM taken WHERE cellKey = ? ORDER BY rowid').all(cellKey) as { refKey: string; charId: string }[]) {
    (out[r.refKey] ??= []).push(r.charId);
  }
  return out;
}

/** OT3-508: `rows` with an inline `taken` (an older build's write, a tool's) merged in. Mutates
 *  and returns `rows`. True in `.extra` when the inline copy held something the rows did not. */
function unionTaken(rows: Record<string, string[]>, inline: unknown): { taken: Record<string, string[]>; extra: boolean } {
  let extra = false;
  if (inline && typeof inline === 'object') {
    for (const [ref, ids] of Object.entries(inline as Record<string, unknown>)) {
      if (!Array.isArray(ids)) continue;
      for (const id of ids) {
        if (typeof id !== 'string') continue;
        const have = (rows[ref] ??= []);
        if (!have.includes(id)) { have.push(id); extra = true; }
      }
    }
  }
  for (const k of Object.keys(rows)) if (rows[k]!.length === 0) delete rows[k];
  return { taken: rows, extra };
}

function takenSet(taken: Record<string, string[]> | undefined): Set<string> {
  const s = new Set<string>();
  for (const [ref, ids] of Object.entries(taken ?? {})) for (const id of ids) s.add(ref + TAKEN_SEP + id);
  return s;
}

/** OT3-508, for tools and tests that open world.db directly: the cell doc as the game sees it,
 *  its pickup rows folded back into `taken` (merged with any inline copy). */
export function readFullCellDoc(db: DatabaseSync, cellKey: string, json: string): CellDoc {
  const doc = JSON.parse(json) as CellDoc;
  if (!hasTakenTable(db)) return doc;
  const { taken } = unionTaken(readTakenRows(db, cellKey), doc.taken);
  if (Object.keys(taken).length) doc.taken = taken; else delete doc.taken;
  return doc;
}
import { CellText, plainText, type Copy } from './celltext';
import { log } from '../log';
import { metrics, timeFlush } from '../metrics';
import { guardedInterval } from '../core/beat';

export interface PlacedObject {
  netId: number;
  recordId: string;
  cellKey: string;
  x: number;
  y: number;
  z: number;
  rotZ: number;
  count: number;
  byId: number; // transient playerId of the spawner; informational in restored state
  byAccount?: string; // the spawner's account: who may delete or lock it later (H3); absent = server/legacy
  // The dropped item's own state (wear, charge, soul), so a pickup is not a pristine copy.
  state?: { condition?: number; charge?: number; soul?: string };
  actor?: boolean; // a runtime-spawned net actor the holder streams (kept last by the cell-state trim)
  /** OT3-1063 (finding 445): the sim peer session whose engine has the actor's body (worldstate.ts
   *  engineOf). A row of any other names a body nobody has. Never on the wire. */
  engine?: string;
  /** OT3-278: a PRIVATE script spawn (a sleeper's assassin): the character whose client-run
   *  script placed it. Named, listed and relayed only to viewers of that character's world
   *  (them and party members following them); never on the wire. */
  owner?: { charId: string; at: number; tag?: string; by?: string; also?: string[]; k?: string; // by (finding 637): the character whose script asked, when it is not charId
    summon?: true; // finding 903: conjured by a private spawn; ends with the engine that ran the spell
    owed?: true; // finding 890: a counted spawn killed while its character was away stands again for them
    uncounted?: true; // finding 1555: owed because their page left first; its late report may still say it was counted
    reading?: { g: string; n: number }; // finding 1555: it fell a moment ago; counted once this global of theirs has come to `n`. Judged after a restart
    pet?: true; // finding 746: it follows, or has followed, the character it was made for
    stays?: number }; // finding 1756: when it was told to stay (ms); only a talk with it takes it along again
  /** OT3-805: a sim peer's summon of a phase-tagged actor: the summoner's phase keys. Listed and
   *  relayed only to viewers in one of them; never on the wire. Absent = every phase. */
  phases?: string[];
  /** OT3-1689 (finding 195): a human's drop of stolen goods: the dropper's character and the
   *  stolen marks the dropped stack carries (stolen.ts moveStolen, bounded by the count). Moved
   *  to whoever else's take the server accepts. Never on the wire. */
  stolen?: { from: string; marks: StolenEntry[] };
}

// OT3-969: `st` is the entry's stateful stacks (wear, charge, soul), the shape of a character's
// itemStates bucket (one entry per stack with its size); units it does not cover are fresh. The
// server's own record of what was put in (core/containerstates.ts), never on the wire. A row
// written before it has none, which reads as "every unit fresh": no migration.
export type ContainerItems = { id: string; n: number; st?: ItemStateDoc[] }[];

/** OT3-126: what `now` holds above the first-seen `origin`, per record id (a deposit), with the
 *  states the deposit holds (OT3-969: what was put in is what carries a state).
 *  Finding 2771: a stack in a state the first-seen row does not have (a filled gem where an empty one lay) is a deposit too,
 *  whatever the counts say: by the count alone it was the chest's own one, and went when the chest was filled again. */
export function depositsOver(origin: ContainerItems, now: ContainerItems): ContainerItems {
  const base = new Map<string, number>();
  for (const o of origin) base.set(o.id.toLowerCase(), (base.get(o.id.toLowerCase()) ?? 0) + o.n);
  const out = new Map<string, { id: string; n: number; st: ItemStateDoc[] }>();
  for (const i of now) {
    const k = i.id.toLowerCase();
    const have = out.get(k);
    if (have) { have.n += i.n; have.st.push(...(i.st ?? [])); } else out.set(k, { id: i.id, n: i.n, st: [...(i.st ?? [])] });
  }
  const extra: ContainerItems = [];
  for (const [k, e] of out) {
    const over = e.n - (base.get(k) ?? 0);
    const mine = notAmong(e.st, origin.flatMap((o) => (o.id.toLowerCase() === k ? o.st ?? [] : [])));
    const n = Math.min(e.n, Math.max(over, mine.reduce((s, st) => s + (st.n ?? 1), 0)));
    if (n <= 0) continue;
    const dep: ContainerItems[number] = { id: e.id, n };
    addStates(dep, mine);
    extra.push(dep);
  }
  return extra;
}

/** The stateful stacks of `now` that `was` does not have, unit by unit. */
function notAmong(now: readonly ItemStateDoc[], was: readonly ItemStateDoc[]): ItemStateDoc[] {
  const key = (s: ItemStateDoc): string => JSON.stringify([s.condition ?? null, s.charge ?? null, s.soul?.toLowerCase() ?? null]);
  const had = new Map<string, number>();
  for (const s of was) had.set(key(s), (had.get(key(s)) ?? 0) + (s.n ?? 1));
  return now.flatMap((s) => {
    if (s.condition === undefined && s.charge === undefined && s.soul === undefined) return [];
    const same = Math.min(had.get(key(s)) ?? 0, s.n ?? 1), left = (s.n ?? 1) - same;
    had.set(key(s), (had.get(key(s)) ?? 0) - same);
    return left > 0 ? [{ ...s, n: left }] : [];
  });
}

// THE KEYED MAPS HAVE A CEILING TOO. placed and deleted were capped (worldstate.ts) after
// 3,400 drops made a cell undecodable; moved, locks, doors and memberVars were not, and
// ~11k ObjectMoves (three minutes at 60 msg/s from one client, each naming a fresh ref)
// pushed WorldCellState past the LSER node ceiling the same way — every entrant thereafter
// disconnected BAD_PROTO, permanently, because the doc is persisted. Same number as
// MAX_PLACED_PER_CELL: far past any honest cell, half the ceiling left for the rest.
export const MAX_KEYS_PER_CELL = 2000;

/** True (and logged) when `key` is NEW to `map` and the map is already at the cap. An
 *  existing key always updates: the cap bounds growth, not play. `size` overrides the
 *  count for a map whose entries are nested (memberVars). */
export function cellMapFull(
  map: Record<string, unknown>, key: string, cellKey: string, what: string, by: string, size?: number,
): boolean {
  if (key in map) return false;
  if ((size ?? Object.keys(map).length) < MAX_KEYS_PER_CELL) return false;
  log('warn', 'world.cell_map_full', { cellKey, map: what, by, cap: MAX_KEYS_PER_CELL });
  return true;
}

export interface CellDoc {
  placed: Record<string, PlacedObject>; // key "n:<netId>"
  deleted: string[]; // refKey tombstones
  moved: Record<string, { x: number; y: number; z: number; rotZ: number }>; // content refs
  locks: Record<string, number | null>; // null = unlocked
  traps?: Record<string, true>; // OT3-366: refKey -> the content trap is gone (disarmed or sprung)
  doors: Record<string, boolean>; // open?
  // `origin` is the FIRST-SEEN contents (the leveled-loot roll that became canonical).
  // Kept so a reset can RESTOCK the container rather than merely forgetting it: a client
  // already standing there has no idea what was originally inside, and TES3MP's answer —
  // kick everyone, or let them desync — is the failure this exists to avoid. It also
  // makes merchant gold come back, the other half of that same complaint.
  // `gold` is a MERCHANT's purse, present only for containers that are actually traders.
  // It has to be canonical for the same reason the stock does: left per-client, every player
  // sells into a purse that never empties, which is the other half of the merchant
  // duplication. Trainers touch this field and nothing else.
  // `goldRestockAt` is an ABSOLUTE game-hour reading, not a wall clock: a merchant restocks
  // on the world's calendar, which players can push forward by resting.
  containers: Record<string, {
    items: ContainerItems; stateSeq: number; origin?: ContainerItems;
    gold?: number; goldOrigin?: number; goldRestockAt?: number;
    // [economy] merchantPurse = character: each character's own purse (charId -> gold and the
    // personal game hour it refills to goldOrigin). Absent = untouched (goldOrigin).
    purses?: Record<string, { gold: number; restockAt: number }>;
    // OT3-126: a merchant's restocking entries (negative count in its record) at first-seen
    // counts; the 24h restock tops `items` back up to these and nothing else.
    restock?: ContainerItems;
    // OT3-367: record id (lower case) -> how many a merchant held ABOVE its first-seen stock at the
    // last 24h restock (what players sold in) and still does; at the next one they go.
    soldOver?: Record<string, number>;
    // The same before finding 917: the ids only. Never written, and never any other shape: the build before reads these
    // rows again after a rollback and throws on anything but a list.
    soldSeen?: string[];
    // OT3-640: a merchant's FIXED stock (first-seen `origin`, not a restocking entry) that is
    // below its first-seen count: record id (lower case) -> the ABSOLUTE game hour it was first
    // short. The shortfall comes back [economy] fixedStockRestockHours later (worldstate.ts
    // restockFixedStock); a sale back that covers it clears the stamp.
    fixedOutAt?: Record<string, number>;
    // OT3-1608 (finding 138): a merchant's restocking LEVELLED entries (list, |count|, what each
    // spawned); the 24h restock re-rolls the sold units (core/organic-loot.ts restockLevelled).
    levStock?: { l: string; n: number; got: { id: string; n: number }[] }[];
    // OT3-82: each character's own copy, made on its first take/put (charId -> view).
    // `items` above stays the shared roll a character without a view sees.
    views?: Record<string, { items: ContainerItems; stateSeq: number; atH?: number; roll?: ContainerItems }>; // roll: OT3-1607
    // OT3-380: a plant (organic container) or a Respawn-flagged one the client reported: its views refill after 30 game days.
    organic?: true;
    // OT3-179: a personal stash -- shared `items` stay empty, a reset never touches it.
    stash?: true;
    // OT3-278: a unique's no-drop strip that has not seen the holder's corpse yet: its seed is
    // taken for its quest items only (worldstate.ts containerOpen).
    stripped?: true;
  }>;
  // M4: last actor snapshot folded when the cell went dormant ({actors:[...]}, JSON-safe),
  // and per-actor highest processed deathNo (dedup + death persistence) with the ABSOLUTE
  // game hour it happened at, so the record expires on fCorpseRespawnDelay (WorldState
  // .liveDeaths). Older docs hold a bare deathNo; WorldState.deathsOf upgrades them in place.
  actorOverrides?: unknown;
  // `story`: written by the OT3-164 stopgap only; OT3-269 clears such a death on first read.
  // `reset` (OT3-270): a story-relevant unique actor's shared death, forgotten after UNIQUE_RESET_HOURS;
  // `openWorld`: any other unique actor's, forgotten after UNIQUE_OPEN_WORLD_HOURS (worldstate.ts).
  // `paced` (OT3-641): an ordinary content actor that comes back anyway (Respawn-flagged or open
  // world): forgotten sooner in a cell many characters use (core/respawnpace.ts).
  // `rec`, `by` (finding 1470): a content actor's record, and the characters who hold this death as their own fact: the body
  // becomes theirs (forkCorpses) when it is forgotten. `fell` (finding 1720): where it lies, for after a restart.
  actorDeaths?: Record<string, { deathNo: number; atH: number; respawns?: true; story?: true; reset?: true; openWorld?: true; paced?: true; lev?: true; rec?: string; by?: string[];
    kept?: true; // finding 2620: a runtime creature's body that outlived its engine, for what somebody had put on it
    fell?: { x: number; y: number; z: number; rotZ: number }; paid?: Record<string, string[]>; // `paid` (finding 1841): handed over before anybody had looked at the body
    gifts?: Record<string, Record<string, number>>; had?: string[]; mates?: string[]; host?: string }>; // `mates` (finding 2450): the killers' friends beside them, to whom it does not count, `host` the one of them whose lent room it was (1802); `gifts` (finding 1621): what its own death script puts on each killer's copy; 0 once it lies there; `had` (1802): noShare
  // OT3-1063 (findings 294/295): arrows an avatar left in a peer actor, refKey -> charId -> item ->
  // count. The shooter's, waiting for its own copy of the corpse; saved, so a restart keeps them.
  stuckArrows?: Record<string, Record<string, Record<string, number>>>;
  // Finding 1721: what characters had put on a body that has stood up again, refKey -> charId -> items: he carries it,
  // and it is on their own copy of his next body (worldstate.ts keepLaid, applyStuck).
  leftOn?: Record<string, Record<string, ContainerItems>>;
  // Finding 2622: what players had sold to a trader who died and stood up again: his to sell when he trades again. `own`: how many of
  // each thing were his own when he was first seen, to tell the two apart on a body that still has both (worldstate.ts withoutSold).
  soldLeft?: Record<string, { items: ContainerItems; own: Record<string, number> }>;
  // OT3-3268: who fought an actor of this cell, refKey -> one row for the original and one for each copy (`v`): the characters and
  // when they last landed a blow (ms), and the phase the fight is in (`k`). core/greetowners.ts keeps it, for six hours.
  fought?: Record<string, { v?: string; k?: string; by: Record<string, number> }[]>;
  /** Finding 2363 (OT3-3346): in a player's home, whose world a thing somebody laid down lies in, refKey -> the character
   *  (core/homethings.ts). With [rules] homeThingsApart off: whoever laid it down. Beside the rows, not in them: an older build
   *  sends a row with every field it does not know. Not listed = laid down before; its account says whose. */
  homes?: Record<string, string>;
  /** Of `homes`, what a guest laid down in somebody else's world: refKey -> that guest, who sees it wherever they stand in that room. */
  homesBy?: Record<string, string>;
  // M6: per-object MWScript locals, refKey -> {varName: value}.
  memberVars?: Record<string, Record<string, number>>;
  // Phase 4: refKey -> the enabled state a script last set. A `true` is a scripted reveal
  // (backlog 218) replayed on entry; an absent key is whatever the content files say.
  enabled?: Record<string, boolean>;
  // Who follows whom, refKey -> the CHARACTER followed (a session id dies with the process;
  // WorldState.hydrateFollows resolves it back to one). Escort rides along as claimed.
  follows?: Record<string, { charId: string; escort?: EscortOrder; followTo?: EscortOrder /* a Follow's end: phase/walkend.ts storedEnd */ }>;
  // OT3-165: content-ref world items a CHARACTER took, refKey -> charIds. Gone for them only;
  // `deleted` stays the shared tombstone (the peer's, and anything a script removed).
  taken?: Record<string, string[]>;
  // OT3-381: content refs a CHARACTER opened by hand (lockpick, key), refKey -> charIds. Open for
  // them only; `locks` stays the shared state (the content default, or a script's / the peer's).
  unlocked?: Record<string, string[]>;
  // OT3-1063 (finding 021): content traps a CHARACTER disarmed or sprung, refKey -> charIds. Gone
  // for them only, as a hand unlock is open for them only; `traps` stays the shared removal.
  disarmed?: Record<string, string[]>;
  // OT3-1063 (finding 048): a content ACTOR standing away from the cell the content files load it
  // in (a companion taken into a dungeon, a trader that wandered over a border). Under its HOME
  // cell, where it is (`awayActors`: refKey -> the cell and the pose it crossed in at); under the
  // cell it stands in, where it comes from (`visitors`: refKey -> its home and that pose). Both
  // move with each crossing (worldstate.ts noteActorAway) and go into the cell states, so an
  // engine that loads the actor fresh (a restarted peer, a friend's client) carries it there.
  awayActors?: Record<string, { cell: string; x: number; y: number; z: number; rotZ: number }>;
  visitors?: Record<string, { from: string; x: number; y: number; z: number; rotZ: number }>;
  /** Finding 1472: of `awayActors`, those a fight drew over the border, and when they last crossed one. Nobody took them along. */
  drawnOff?: Record<string, number>;
  // OT3-1063 (finding 069): A PRIVATE FIGHT'S CORPSE, LOOTED BY ITS KILLERS. refKey -> what the
  // holder's copy carried at its death (minus the quest items questloot.ts already paid), the
  // fork's members (`chars`) and the wall clock it was seeded at (`at`). The original's own row
  // stays in `containers` (it still stands, alive, for everyone else); each member loots their
  // own copy (`views`, made on their first take/put, as OT3-82's) and nobody else sees it.
  // `gifts` (finding 482): the items the actor's own death script put on each member's copy.
  // `laid` (finding 2362): the items a member put on it themselves; a body with one of them on it waits.
  // `fell` (finding 1140): where it fell; the body lies there whenever a member loads the cell.
  forkCorpses?: Record<string, CellDoc['containers'][string] & { chars: string[]; at: number; since?: Record<string, number>; script?: boolean; gifts?: Record<string, string[]>; laid?: Record<string, string[]>; fell?: { x: number; y: number; z: number; rotZ: number } }>;
  // OT3-1063 (finding 1143): who killed here an NPC their quest had brought from another cell (`from`), and where
  // it fell. What is on the body is the `containers` row of the same ref.
  farBodies?: Record<string, Record<string, { from: string; x: number; y: number; z: number; rotZ: number; at: number }>>;
  // OT3-503 slice 7 (hub overflow, off by default): the cell lease epoch this world's own row of
  // a HUB cell was written under (core/hubcells.ts load: an own row stamped at or after the shared
  // doc's epoch is newer than it -- its publish failed).
  hubEpoch?: number;
}

// OT3-278: a DELETED character's per-character rows in a cell doc (its container views, the
// NPCs following it, the content refs it took). Character deletion runs in the gateway, which
// cannot edit a running world's cell cache, so a world prunes these when it loads the doc
// (CellStore.get) against the player store's erased tombstones. Its facts live in its own
// PlayerDoc and go with it. Returns whether anything was removed.
// OT3-278 (integration): one prune for both fixes (progression's views/follows/takes, the
// containers fix's pickups/copies); see pruneCharacters below.
export function pruneErasedChars(doc: CellDoc, isErased: (charId: string) => boolean): boolean {
  return pruneCharacters(doc, isErased) > 0;
}

export function emptyCellDoc(): CellDoc {
  return { placed: {}, deleted: [], moved: {}, locks: {}, doors: {}, containers: {} };
}

const SWEEP_MS = 45_000;
const NET_ID_BLOCK = 128;

// M6 shared world state lives alongside the M3/M4 counters in world/global.json.
export interface FactionState {
  rank: number;
  reputation?: number;
  expelled?: boolean;
}

// OT3-51: journal, factions and bounty are per character (PlayerDoc); only world globals and
// the peer's seed stay shared. Old global.json files carrying the dropped fields are ignored.
interface WorldSharedState {
  globals: Record<string, { value: number; seq: number }>; // world MWScript globals + LWW seq
  // 1.7.1, STANDALONE (owner-less) worlds only: what the PEER is seeded with at join. Its own
  // doc is throwaway there, so GlobalVarSync/GlobalScriptsSync from it were always empty and
  // the world it simulates ran every gate the "not yet" way. Humans keep theirs on their docs.
  campaignGlobals?: Record<string, number>;
  scripts?: string[];
  /** OT3-541: the world's own run of vanilla Startup was handed to a peer (once per world).
   *  Read only: OT3-543 folds it into setupRan. */
  startupRan?: boolean;
  /** OT3-543: the world new-game scripts (core/worldsetup.ts) already handed to a peer. */
  setupRan?: string[];
}

function emptyWorldSharedState(): WorldSharedState {
  return { globals: {} };
}

// M7 world state, persisted next to the M3/M4/M6 globals in world/global.json.
export interface WorldTimeState {
  gameHour: number;
  day: number;
  month: number;
  year: number;
  timeScale: number;
}

export interface WeatherState {
  current: number;
  next?: number;
  transition?: number;
  movedAt?: number; // finding 2952: wall clock, when it last began to turn to another weather
}

interface CellResetEntry {
  cellKey: string;
  intervalSec: number; // 0 = manual only (operator/plugin driven)
  lastResetMs: number; // wall clock of the last reset; survives restart
}

interface WorldM7State {
  time: WorldTimeState;
  // Last known weather per region, handed to the next region authority on claim.
  weather: Record<string, WeatherState>;
  // OT3-83: ModRegion chances a script set (endgame blight), region -> per-weather chances.
  // Replayed to every joiner; the engine keeps them only in memory.
  modRegions?: Record<string, number[]>;
  resets: Record<string, CellResetEntry>; // cellKey -> schedule
}

function emptyWorldM7State(): WorldM7State {
  // Morrowind's own start date, 16 Last Seed (months count from 1; DaysPassed counts from this day, worldtime.ts
  // EPOCH_DAYS; OT3-3462: it was month 7, and DaysPassed stood still for 31 days); timeScale 30 = vanilla.
  return { time: { gameHour: 9, day: 16, month: 8, year: 427, timeScale: 30 }, weather: {}, modRegions: {}, resets: {} };
}

interface GlobalDoc {
  nextNetIdCeiling: number;
  // (M4 kill tallies moved to the `kill` table, OT3-89; legacy doc.kills is only migrated.)
  quest?: WorldSharedState; // M6 (OT3-51: world part only)
  m7?: WorldM7State; // M7 clock / weather / cell-reset schedule
  // Backlog 298: the content list (file names, load order) every c:<index>:<contentFile>
  // key in the cell docs was written against. Stamped when the peer's manifest becomes
  // authoritative; a later boot under a different list remaps the keys (setContentList).
  content?: string[];
}

/** Rewrites every content-ref key in `doc` through `idxMap` IN PLACE (references held by a
 *  live WorldState stay valid). Keys whose file is gone are dropped. actorOverrides is a
 *  dormant snapshot of the peer's own actors, keyed the same way inside an opaque blob: it
 *  is cleared rather than walked, and the peer re-simulates the cell from content. */
function remapCellDoc(doc: CellDoc, idxMap: Map<number, number>): { changed: number; dropped: number } {
  let changed = 0, dropped = 0;
  const rk = (k: string): string | null => remapRefKey(k, idxMap);
  const rekey = (rec: Record<string, unknown> | undefined): void => {
    if (!rec) return;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      const nk = rk(k);
      if (nk === null) { dropped++; continue; }
      if (nk !== k) changed++;
      out[nk] = v;
    }
    for (const k of Object.keys(rec)) delete rec[k];
    Object.assign(rec, out);
  };
  rekey(doc.moved); rekey(doc.locks); rekey(doc.traps); rekey(doc.doors); rekey(doc.containers);
  rekey(doc.actorDeaths); rekey(doc.memberVars); rekey(doc.enabled); rekey(doc.follows);
  rekey(doc.taken); rekey(doc.unlocked); rekey(doc.disarmed);
  rekey(doc.awayActors); rekey(doc.visitors); rekey(doc.drawnOff); // OT3-1063 (finding 048)
  rekey(doc.forkCorpses); // OT3-1063 (finding 069)
  rekey(doc.farBodies); // finding 1143
  rekey(doc.stuckArrows); // OT3-1063 (finding 295)
  rekey(doc.leftOn); // finding 1721
  rekey(doc.soldLeft); // finding 2622
  rekey(doc.fought); // OT3-3268
  const deleted: string[] = [];
  for (const k of doc.deleted) {
    const nk = rk(k);
    if (nk === null) { dropped++; continue; }
    if (nk !== k) changed++;
    deleted.push(nk);
  }
  doc.deleted.splice(0, doc.deleted.length, ...deleted);
  if (doc.actorOverrides !== undefined) { delete doc.actorOverrides; dropped++; }
  return { changed, dropped };
}

function copyLevStock(l: NonNullable<CellDoc['containers'][string]['levStock']>): NonNullable<CellDoc['containers'][string]['levStock']> {
  return l.map((e) => ({ l: e.l, n: e.n, got: e.got.map((g) => ({ ...g })) }));
}

export class CellStore {
  /** Finding 2363: a room's record this long (characters of JSON) is said in the log, once a run: it is read and written whole, on the
   *  loop everybody waits for. 2000 things, all a room could hold before each world and each account had a limit of its own, are some 600,000
   *  (300 each): with a room's chests and locals beside them an ordinary room stays under it, and past it several full shelves share one record. */
  static LARGE_RECORD = 1_000_000;
  private readonly largeSaid = new Set<string>();
  private readonly db: DatabaseSync;
  private cache = new Map<string, CellDoc>();
  private dirty = new Set<string>();
  /** OT3-508: per cached cell, the pickups its `taken` rows hold on disk (ref NUL charId), so a
   *  flush writes only the rows that changed. Absent = not known (read from the table on use). */
  private savedTaken = new Map<string, Set<string>>();
  /** OT3-3142: the text of every loaded room's copies, kept between two writes. */
  private readonly text = new CellText();
  private sweepTimer: NodeJS.Timeout;
  private nextNetId = 1;
  private netIdCeiling = 1; // ids < ceiling are reserved on disk
  private kills = new Map<string, number>();
  private quest: WorldSharedState = emptyWorldSharedState();
  private m7: WorldM7State = emptyWorldM7State();
  private content: string[] | undefined;
  private globalLoaded: Promise<void>;
  private globalWrite: Promise<void> = Promise.resolve();

  /** Does a cell reset RESTOCK containers to their first-seen contents?
   *
   *  True everywhere a campaign is played, so a world does not stay stripped. False in the
   *  shared world, where it is an item faucet: cells there reset on a timer AND anything a
   *  character is carrying now follows them home (it has to, or dropping something there
   *  does not stick). Loot a chest, wait for the reset, loot it again, walk home with all of
   *  it. Everything else a reset does — clearing placements, deaths, locks — still happens;
   *  a looted container in the shared world simply stays looted. */
  private readonly restockOnReset: boolean;

  constructor(dataDir: string, restockOnReset = true) {
    this.restockOnReset = restockOnReset;
    this.db = openDb(join(dataDir, 'world', 'world.db'), CELL_MIGRATIONS);
    this.sweepTimer = guardedInterval('cells_flush', () => this.flushAll(), SWEEP_MS);
    this.sweepTimer.unref();
    for (const r of this.db.prepare('SELECT ref_id, n FROM kill').all() as { ref_id: string; n: number }[]) this.kills.set(r.ref_id, r.n);
    this.globalLoaded = Promise.resolve(this.loadGlobal()).then((g) => {
      if (g && Number.isInteger(g.nextNetIdCeiling) && g.nextNetIdCeiling > 0) {
        this.nextNetId = g.nextNetIdCeiling;
        this.netIdCeiling = g.nextNetIdCeiling;
      }
      if (g?.quest) this.quest = { globals: g.quest.globals ?? {}, ...(g.quest.campaignGlobals ? { campaignGlobals: g.quest.campaignGlobals } : {}), ...(g.quest.scripts ? { scripts: g.quest.scripts } : {}), ...(g.quest.startupRan === true ? { startupRan: true } : {}), ...(Array.isArray(g.quest.setupRan) ? { setupRan: g.quest.setupRan.map(String) } : {}) };
      if (Array.isArray(g?.content)) this.content = g.content.map(String);
      if (g?.m7) {
        const base = emptyWorldM7State();
        this.m7 = {
          time: { ...base.time, ...g.m7.time },
          weather: g.m7.weather ?? {},
          modRegions: g.m7.modRegions ?? {},
          resets: g.m7.resets ?? {},
        };
      }
    });
  }

  ready(): Promise<void> {
    return this.globalLoaded;
  }

  private writeGlobal(): void {
    // Serialized behind the previous write (atomic tmp+rename each time) and tracked so
    // flush/close can await durability — a kill tally or journal advance must not be lost
    // on shutdown. The netId ceiling always leads the counter, so a crash skips a block
    // rather than reissuing an id.
    this.globalWrite = this.globalWrite.then(() => this.writeGlobalNow());
  }

  /** OT3-1707 (finding 252): a world_global or kill write that failed (SQLITE_BUSY past the
   *  busy timeout, SQLITE_FULL/ENOSPC on a full disk) was logged and forgotten: nothing wrote it
   *  again until some unrelated change did. The netId ceiling could therefore stay behind the ids
   *  already handed out (a crash then reissues them) and shared quest state stayed stale on disk.
   *  The sweep (flushAll) retries both. */
  private globalFailed = false;
  private killFailed = new Set<string>();

  private putGlobal(content = this.content): void {
    const doc: GlobalDoc = {
      nextNetIdCeiling: this.netIdCeiling,
      quest: this.quest,
      m7: this.m7,
      ...(content ? { content } : {}),
    };
    this.db
      .prepare('INSERT INTO world_global (id, doc) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET doc = excluded.doc')
      .run(JSON.stringify(doc));
  }
  private async writeGlobalNow(): Promise<void> {
    try {
      this.putGlobal();
      this.globalFailed = false;
    } catch (err) {
      this.globalFailed = true;
      metrics.persistFlushFailed.inc({ store: 'cells' }); // OT3-1714: the save-failure alert must see it
      log('error', 'world.global_flush_failed', { error: String(err) });
    }
  }

  // Reads the world's single global row (netId ceiling, kill tallies, shared quest/M7 state).
  private loadGlobal(): GlobalDoc | undefined {
    const row = this.db.prepare('SELECT doc FROM world_global WHERE id = 1').get() as
      { doc: string } | undefined;
    return row ? (JSON.parse(row.doc) as GlobalDoc) : undefined;
  }

  // Monotonic u32, restart-safe; never reused.
  allocNetId(): number {
    const id = this.nextNetId++;
    // `>=`, not `>`: ids BELOW the ceiling are the ones reserved on disk. At `nextNetId ===
    // ceiling` the id just handed out is the ceiling itself, so a crash before the next
    // writeGlobal lands would restart at the same value and issue it twice -- two live
    // objects sharing a netId the protocol assumes is unique forever.
    if (this.nextNetId >= this.netIdCeiling) {
      this.netIdCeiling = this.nextNetId + NET_ID_BLOCK;
      this.writeGlobal();
    }
    return id;
  }

  bumpKill(refId: string): number {
    const n = (this.kills.get(refId) ?? 0) + 1;
    this.kills.set(refId, n);
    this.writeKill(refId);
    return n;
  }

  private writeKill(refId: string): void {
    try {
      this.db.prepare('INSERT INTO kill (ref_id, n) VALUES (?, ?) ON CONFLICT(ref_id) DO UPDATE SET n = excluded.n').run(refId, this.kills.get(refId) ?? 0);
      this.killFailed.delete(refId);
    } catch (err) {
      this.killFailed.add(refId);
      metrics.persistFlushFailed.inc({ store: 'cells' }); // OT3-1714: the save-failure alert must see it
      log('error', 'world.kill_write_failed', { refId, error: String(err) });
    }
  }

  killCount(refId: string): number {
    return this.kills.get(refId) ?? 0;
  }

  /** Every record with a tally, for the join-time replay (GetDeadCount on a fresh engine). */
  allKills(): [string, number][] {
    return [...this.kills.entries()];
  }

  // World-shared globals + the peer's seed. Mutate through worldShared() then call saveShared()
  // — writes are atomic and coalesced by the same fire-and-forget path as the counters.
  worldShared(): WorldSharedState {
    return this.quest;
  }

  saveShared(): void {
    this.writeGlobal();
  }

  // M7 world state (clock, per-region weather, cell-reset schedule). Same contract as
  // worldShared(): mutate in place, then saveShared() to schedule the atomic write.
  worldM7(): WorldM7State {
    return this.m7;
  }

  contentList(): string[] | undefined {
    return this.content;
  }

  /** Backlog 298: pin the world's content list (names in load order, i.e. the contentFile
   *  index space every c: key lives in). Synchronous on purpose — node:sqlite is, and a
   *  remap that ran while the peer was already sending events for a cell would race it.
   *
   *  No stored list = a world from before the stamp: adopt now and continue (null). Same list
   *  = nothing to do. A different list = rewrite every cell doc, cached and on disk, by file
   *  NAME: a key whose file moved gets its new index, one whose file is gone is dropped.
   *  Case-insensitive, as the engine resolves content files. */
  setContentList(names: string[]): { changed: number; dropped: number } | null {
    if (sameContentList(this.content, names)) return null;
    let result: { changed: number; dropped: number } | null = null;
    if (this.content !== undefined) {
      const idxMap = contentIndexMap(this.content, names);
      let changed = 0, dropped = 0;
      const seen = new Set<string>();
      const loaded = [...this.cache].map(([key, doc]) => ({ key, doc, json: JSON.stringify(doc), dirty: this.dirty.has(key) }));
      try { tx(this.db, () => {
        const rows = this.db.prepare('SELECT cellKey, doc FROM cells').all() as { cellKey: string; doc: string }[];
        const upd = this.db.prepare('UPDATE cells SET doc = ? WHERE cellKey = ?');
        for (const row of rows) {
          seen.add(row.cellKey);
          const cached = this.cache.get(row.cellKey);
          const doc = cached ?? readFullCellDoc(this.db, row.cellKey, row.doc);
          const r = remapCellDoc(doc, idxMap);
          changed += r.changed; dropped += r.dropped;
          if (cached) this.markDirty(row.cellKey);
          else if (r.changed || r.dropped) {
            upd.run(plainText(doc), row.cellKey); // the doc as stored: everything but `taken`, which lives in its own rows (OT3-508)
            this.syncTaken(row.cellKey, doc); // OT3-508: the pickup rows are re-keyed with it
            this.savedTaken.delete(row.cellKey);
          }
        }
        for (const [key, doc] of this.cache) {
          if (seen.has(key)) continue;
          const r = remapCellDoc(doc, idxMap);
          changed += r.changed; dropped += r.dropped;
          this.markDirty(key);
        }
        // Finding 2591: the rooms in memory and the new list's stamp go with it. Left to the sweep and to a write of its own, a server killed in
        // between had the new stamp over rooms with the old numbers, which nobody corrects any more.
        for (const key of this.cache.keys()) this.writeKey(key, true);
        this.putGlobal([...names]);
      }); } catch (err) { // rolled back: the loaded rooms have the old numbers again too, in the same objects, or the next sweep wrote the new ones under the old list
        for (const { key, doc, json, dirty } of loaded) {
          for (const k of Object.keys(doc)) delete (doc as unknown as Record<string, unknown>)[k];
          Object.assign(doc, JSON.parse(json));
          this.touch(key);
          this.savedTaken.delete(key);
          if (dirty) this.dirty.add(key); else this.dirty.delete(key);
        }
        throw err;
      }
      result = { changed, dropped };
      log('warn', 'world.content_remapped', { changed, dropped, from: this.content.join(','), to: names.join(',') });
    }
    this.enabledPeek.clear(); // OT3-723: the rows were re-keyed
    this.content = [...names];
    this.writeGlobal();
    return result;
  }

  // Wipes every delta for a cell (M7 operator reset) and flushes it immediately, so a
  // crash right after a reset cannot resurrect the old doc from disk.
  // Reset to the content-file state. Containers are RESTOCKED to their first-seen roll
  // rather than forgotten: a client standing in the cell cannot reconstruct what was
  // originally inside, so "forget it" leaves them looking at a looted chest forever while
  // the server thinks it is full. Returns the restored doc so the caller can push an
  // authoritative snapshot to whoever is standing there (see WorldState.sendCellSnapshot).
  async resetCell(cellKey: string): Promise<CellDoc> {
    const before = this.cache.get(cellKey) ?? (await this.get(cellKey));
    const doc = emptyCellDoc();
    for (const [key, cont] of Object.entries(before.containers)) {
      if (!this.restockOnReset || cont.stash) {
        // Shared world: CARRY THE ROW FORWARD, looted as it stands. Dropping it looked the
        // same from outside but re-armed the faucet: containerOpen treats a missing row as
        // "first open" and adopts the opener's client-declared contents as canonical, so the
        // very next open after a reset re-seeded the full roll. A row that persists means
        // there is no "first open" ever again.
        // gold rides along for the same reason the row does: dropping it re-arms the faucet
        // for the PURSE, because containerOpen adopts the opener's client-declared gold when
        // the field is missing. A carried-forward merchant stays as drained as it was.
        doc.containers[key] = { items: cont.items.map((i) => ({ ...i })), stateSeq: cont.stateSeq + 1,
          ...(cont.origin ? { origin: cont.origin.map((i) => ({ ...i })) } : {}),
          ...(cont.gold !== undefined ? { gold: cont.gold } : {}),
          ...(cont.goldOrigin !== undefined ? { goldOrigin: cont.goldOrigin } : {}),
          ...(cont.goldRestockAt !== undefined ? { goldRestockAt: cont.goldRestockAt } : {}),
          ...(cont.restock ? { restock: cont.restock.map((i) => ({ ...i })) } : {}),
          ...(cont.levStock ? { levStock: copyLevStock(cont.levStock) } : {}), // OT3-1063 finding 331
          ...(cont.soldOver ? { soldOver: { ...cont.soldOver } } : {}),
          ...(cont.stripped ? { stripped: true as const } : {}),
          ...(cont.fixedOutAt ? { fixedOutAt: { ...cont.fixedOutAt } } : {}), // OT3-640: the timers run on
          ...(cont.purses ? { purses: Object.fromEntries(Object.entries(cont.purses).map(([c, v]) => [c, { ...v }])) } : {}),
          ...(cont.stash ? { stash: true as const } : {}),
          ...(cont.views ? { views: Object.fromEntries(Object.entries(cont.views).map(([c, v]) =>
            [c, { items: v.items.map((i) => ({ ...i })), stateSeq: v.stateSeq + 1, ...(v.atH !== undefined ? { atH: v.atH } : {}),
              ...(v.roll ? { roll: v.roll.map((i) => ({ ...i })) } : {}) }])) } : {}),
          ...(cont.organic ? { organic: true as const } : {}) };
        continue;
      }
      if (!cont.origin) continue; // pre-restock doc: nothing to restore it to
      // OT3-126: a restock refills what was TAKEN; it must not erase what was PUT. Anything
      // above the first-seen roll is a deposit and rides through. (A player who took an origin
      // item and put the same one back nets zero: no loss, no duplicate.)
      const items = [...cont.origin.map((i) => ({ ...i })), ...depositsOver(cont.origin, cont.items)];
      const views: NonNullable<typeof cont.views> = {};
      for (const [c, v] of Object.entries(cont.views ?? {})) {
        // OT3-1063 finding 331: a plant copy rolled for this character (OT3-1607) is judged against,
        // and refilled to, that character's own roll; dropping it made the rolled herbs deposits.
        const base = v.roll ?? cont.origin;
        const extra = depositsOver(base, v.items);
        if (extra.length) views[c] = { items: [...base.map((i) => ({ ...i })), ...extra], stateSeq: v.stateSeq + 1, ...(v.atH !== undefined ? { atH: v.atH } : {}),
          ...(v.roll ? { roll: v.roll.map((i) => ({ ...i })) } : {}) };
      }
      // stateSeq keeps CLIMBING across a reset. A client that reconnects mid-reset must
      // never see a lower seq than one it already applied, or its own staleness guard
      // would reject the restock as an out-of-date frame.
      // A restock refills the purse too -- a merchant whose stock is back but whose gold is
      // still zero cannot buy anything, which is half a restock.
      doc.containers[key] = { items, stateSeq: cont.stateSeq + 1, origin: cont.origin.map((i) => ({ ...i })),
        ...(Object.keys(views).length ? { views } : {}),
        ...(cont.organic ? { organic: true as const } : {}),
        ...(cont.goldOrigin !== undefined ? { gold: cont.goldOrigin, goldOrigin: cont.goldOrigin } : {}),
        ...(cont.goldRestockAt !== undefined ? { goldRestockAt: cont.goldRestockAt } : {}),
        ...(cont.restock ? { restock: cont.restock.map((i) => ({ ...i })) } : {}),
        // OT3-1063 finding 331: seeded only on the row's first open, so a reset that dropped it
        // ended this merchant's levelled restock (OT3-1608) for the life of the world.
        ...(cont.levStock ? { levStock: copyLevStock(cont.levStock) } : {}) };
    }
    // OT3-709: what a reset is NOT about rides through. A reset restocks containers and puts the
    // cell's shared deltas back to the content files; it does not undo what a CHARACTER did or a
    // quest decided. `taken` is per-character pickups (OT3-165): dropping it offered every unique
    // floor item again to the character who already holds it (a dupe). `enabled` is the state a
    // script last set (a quest reveal, a scripted disable): dropping it reverted quest progress
    // for everyone. `memberVars` are the cell's object locals (a quest NPC's state machine), and
    // `follows` who follows whom (a companion would stop following at a reset).
    if (before.taken) doc.taken = Object.fromEntries(Object.entries(before.taken).map(([k, who]) => [k, [...who]]));
    if (before.enabled) doc.enabled = { ...before.enabled };
    if (before.leftOn) doc.leftOn = structuredClone(before.leftOn); // finding 1721: a character's own things
    if (before.soldLeft) doc.soldLeft = structuredClone(before.soldLeft); // finding 2622
    if (before.fought) doc.fought = structuredClone(before.fought); // OT3-3268
    if (before.memberVars) doc.memberVars = Object.fromEntries(Object.entries(before.memberVars).map(([k, v]) => [k, { ...v }]));
    if (before.follows) doc.follows = Object.fromEntries(Object.entries(before.follows).map(([k, f]) =>
      [k, { charId: f.charId, ...(f.escort ? { escort: { ...f.escort } } : {}), ...(f.followTo ? { followTo: { ...f.followTo } } : {}) }]));
    // OT3-1063 (finding 048): where an actor stands is not a delta of this cell's content either.
    if (before.awayActors) doc.awayActors = Object.fromEntries(Object.entries(before.awayActors).map(([k, a]) => [k, { ...a }]));
    if (before.drawnOff) doc.drawnOff = { ...before.drawnOff };
    if (before.visitors) doc.visitors = Object.fromEntries(Object.entries(before.visitors).map(([k, v]) => [k, { ...v }]));
    this.cache.set(cellKey, doc);
    this.markDirty(cellKey);
    await this.flushKey(cellKey);
    return doc;
  }



  /** OT3-278: is this character erased (players.db tombstone)? Its per-character rows here
   *  (`taken`, container `views`, `follows`) are dropped when the cell is next loaded. */
  private charGone?: (charId: string) => boolean;
  setCharacterGone(fn: (charId: string) => boolean): void {
    this.charGone = fn;
  }

  /** OT3-399: has this character been away for the configured days? (server.ts: PlayerStore.idleSince) */
  private charIdle?: (charId: string) => boolean;
  /** Finding 941: refs whose SHARED hide can only be a leftover (ContentTable.hidesAfterTalk). */
  private leftoverHide?: (cellKey: string, refKey: string) => boolean;
  setLeftoverHide(fn: (cellKey: string, refKey: string) => boolean): void { this.leftoverHide = fn; }
  /** Finding 1570: the refs of a cell whose own script hides them on a fresh journal (ContentTable.selfHiddenRefs).
   *  With [sharing] scriptClasses on no peer runs that script, so nobody else files the row. */
  private selfHidden?: (cellKey: string) => readonly string[];
  setSelfHidden(fn: (cellKey: string) => readonly string[], elsewhere?: (cellKey: string, refKey: string) => boolean): void {
    this.selfHidden = fn;
    this.hiddenElsewhere = elsewhere;
  }
  /** Finding 1498: does this ref hide itself in ANOTHER cell, the one it is placed in? With the class table off its hide
   *  walked along with whoever's quest had brought it in (finding 047) and was stored where it went: everybody whose quest
   *  brings it in later lost it there, for good. Its own cell holds the hide now, so such a row goes. */
  private hiddenElsewhere?: (cellKey: string, refKey: string) => boolean;
  private dropWalkedHides(cellKey: string, rows: Record<string, boolean> | undefined): number {
    const gone = this.hiddenElsewhere && rows ? Object.keys(rows).filter((k) => rows[k] === false && this.hiddenElsewhere!(cellKey, k)) : [];
    for (const k of gone) delete rows![k];
    return gone.length;
  }
  private fillSelfHidden(cellKey: string, doc: CellDoc): void {
    const walked = this.dropWalkedHides(cellKey, doc.enabled);
    if (walked > 0) {
      log('info', 'world.walked_hides_dropped', { cellKey, refs: walked });
      this.markDirty(cellKey);
    }
    for (const k of this.selfHidden?.(cellKey) ?? []) (doc.enabled ??= {})[k] ??= false;
  }
  /** Finding 1570: the tables have just been keyed to the world's content list: the cells loaded before that. */
  selfHiddenKeyed(): void {
    for (const [cellKey, doc] of this.cache) { this.fillSelfHidden(cellKey, doc); this.touch(cellKey); }
    this.enabledPeek.clear();
  }
  /** Finding 1570: hidden for whoever's quest has not brought it in, stored row or not. */
  hiddenByOwnScript(cellKey: string, refKey: string): boolean { return this.selfHidden?.(cellKey).includes(refKey) === true; }
  setCharacterIdle(fn: ((charId: string) => boolean) | undefined): void { this.charIdle = fn; }

  /** OT3-503 slice 7 (core/hubcells.ts): with hub overflow on, a hub cell loads from the shared
   *  doc, a COPY of it is never written, and the ORIGIN's writes are published. Unset (the
   *  default): every cell is this world's own, as before. */
  private gate?: CellGate;
  setCellGate(gate: CellGate | undefined): void { this.gate = gate; }

  async get(cellKey: string): Promise<CellDoc> {
    const cached = this.cache.get(cellKey);
    if (cached) return cached;
    this.enabledPeek.delete(cellKey); // OT3-723: from here the cached doc answers peekEnabled
    const own = this.db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(cellKey) as
      { doc: string } | undefined;
    const json = this.gate ? this.gate.load(cellKey, own?.doc) : own?.doc;
    const row = json !== undefined ? { doc: json } : undefined;
    const doc = row ? (JSON.parse(row.doc) as CellDoc) : emptyCellDoc();
    if (row) {
      // OT3-508: the pickups live in their own rows; fold them back in. An inline copy (an older
      // build wrote the doc since, a tool) is merged and the doc rewritten without it.
      const rows = readTakenRows(this.db, cellKey);
      this.savedTaken.set(cellKey, takenSet(rows));
      const inline = 'taken' in doc;
      const { taken, extra } = unionTaken(rows, doc.taken);
      if (Object.keys(taken).length) doc.taken = taken; else delete doc.taken;
      if (inline || extra) this.markDirty(cellKey);
    } else this.savedTaken.delete(cellKey);
    this.cache.set(cellKey, doc);
    if (row && this.charGone && pruneCharacters(doc, this.charGone) > 0) {
      log('info', 'world.cell_pruned_erased_chars', { cellKey });
      this.markDirty(cellKey);
    }
    const idleViews = row && this.charIdle ? pruneIdleViews(doc, this.charIdle) : 0;
    const orphans = row ? pruneOrphanNetRows(doc) : 0;
    for (const list of [doc.homes, doc.homesBy]) for (const k of Object.keys(list ?? {})) if (doc.placed[k] === undefined) delete list![k]; // taken under an older build, which does not know the list
    if (idleViews + orphans > 0) {
      log('info', 'world.cell_pruned_idle', { cellKey, idleViews, orphanRows: orphans });
      this.markDirty(cellKey);
    }
    // Finding 941: a slave somebody freed on a build before finding 641 was hidden for everybody. The one
    // who freed it hides it again as their own (their slaveStatus is still 3).
    if (row && doc.enabled && this.leftoverHide) {
      const freed = Object.keys(doc.enabled).filter((k) => doc.enabled![k] === false && this.leftoverHide!(cellKey, k));
      if (freed.length > 0) {
        for (const k of freed) delete doc.enabled[k];
        log('info', 'world.freed_slaves_shown', { cellKey, refs: freed.length });
        this.markDirty(cellKey);
      }
    }
    // Finding 1570: the base of an object its own script hides. A row somebody stored wins. Not marked dirty: every
    // load works it out again, so a cell nobody changed still has no stored document.
    this.fillSelfHidden(cellKey, doc);
    const respelled = row ? lowerRowIds(doc) : 0; // before the compare below: both sides in one spelling
    if (respelled > 0) {
      log('info', 'world.cell_row_ids_lowered', { cellKey, entries: respelled });
      this.markDirty(cellKey);
    }
    const same = row ? pruneRedundantViews(doc) : 0;
    if (same > 0) {
      log('info', 'world.cell_pruned_same_views', { cellKey, views: same });
      this.markDirty(cellKey);
    }
    // OT3-503 slice 7: a hub cell's new origin publishes what it loaded, so a copy has a base.
    if (this.gate?.mayWrite(cellKey)) this.gate.wrote(cellKey, () => JSON.stringify(doc));
    return doc;
  }

  /** OT3-278: the same hook under progression's name (both fixes added one). */
  setErasedCheck(fn: (charId: string) => boolean): void { this.setCharacterGone(fn); }

  /** Every cell this world has stored deltas for — i.e. every cell somebody has CHANGED.
   *
   *  Exactly the set that accumulates litter, and nothing else: a cell nobody has touched has
   *  no row, so this never proposes resetting the whole map. Reads the table rather than the
   *  cache because the cache only holds what is currently loaded, and litter outlives that. */
  cellsWithDeltas(): string[] {
    try {
      const rows = this.db.prepare('SELECT cellKey FROM cells').all() as { cellKey: string }[];
      const keys = new Set(rows.map((r) => r.cellKey));
      // Dirty-but-unflushed cells live only in memory until the next sweep; a litter pass
      // that ran between a drop and its flush would otherwise miss the cell entirely.
      for (const k of this.dirty) keys.add(k);
      return [...keys];
    } catch (err) {
      log('error', 'world.cell_list_failed', { error: String(err) });
      return [];
    }
  }

  /** Finding 2125: how many of `records` that this character's script placed live anywhere in the world. Parses only the
   *  cells on disk that name both: the server waits meanwhile, and on a release night every login is a first one. */
  standingFor(charId: string, records: readonly string[]): number {
    const count = (doc: CellDoc): number => Object.entries(doc.placed ?? {}).filter(([k, p]) => p.owner !== undefined && (p.owner.by ?? p.owner.charId) === charId
      && records.includes(p.recordId.toLowerCase()) && (p.owner.owed === true || doc.actorDeaths?.[k] === undefined)).length;
    let n = 0;
    for (const doc of this.cache.values()) n += count(doc);
    for (const row of this.db.prepare(`SELECT cellKey, doc FROM cells WHERE instr(doc, ?) > 0 AND (${records.map(() => 'instr(lower(doc), ?) > 0').join(' OR ')})`).all(charId, ...records) as { cellKey: string; doc: string }[]) {
      if (!this.cache.has(row.cellKey)) n += count(JSON.parse(row.doc) as CellDoc);
    }
    return n;
  }
  /** Finding 2747: does one of these things lie in this character's own copy of a container, anywhere in the world (a rented chest, a stronghold's)? */
  keptBy(charId: string, ids: readonly string[]): boolean {
    const has = (doc: CellDoc): boolean => Object.values(doc.containers ?? {}).some((c) => c.views?.[charId]?.items.some((i) => ids.includes(i.id.toLowerCase())) === true);
    for (const doc of this.cache.values()) if (has(doc)) return true;
    const rows = this.db.prepare(`SELECT cellKey, doc FROM cells WHERE instr(doc, ?) > 0 AND (${ids.map(() => 'instr(lower(doc), ?) > 0').join(' OR ')})`).all(charId, ...ids) as { cellKey: string; doc: string }[];
    return rows.some((r) => !this.cache.has(r.cellKey) && has(JSON.parse(r.doc) as CellDoc));
  }
  getCached(cellKey: string): CellDoc | undefined {
    return this.cache.get(cellKey);
  }

  /** Finding 2153: does any loaded cell have this runtime object? Its row can stay behind in the cell it left (a crossing report that
   *  was refused, a full cell on the other side) while its values are filed where it is. */
  placedInLoaded(refKey: string): boolean {
    for (const d of this.cache.values()) if (d.placed[refKey] !== undefined) return true;
    return false;
  }

  /** OT3-723: a cell's `enabled` rows (the world's base: Startup, a world script) WITHOUT loading
   *  the cell into the cache: the cached doc's when it is loaded, else read from its row and kept
   *  (only the rows, never the doc) until the cell is next loaded or written. undefined = none.
   *  A character's join reads a few hundred of these (phase/viewmirror.ts). */
  private enabledPeek = new Map<string, Record<string, boolean> | null>();
  peekEnabled(cellKey: string): Readonly<Record<string, boolean>> | undefined {
    const cached = this.cache.get(cellKey);
    if (cached) return cached.enabled;
    const memo = this.enabledPeek.get(cellKey);
    if (memo !== undefined) return memo ?? undefined;
    let rows: Record<string, boolean> | null = null;
    try {
      const own = this.db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(cellKey) as { doc: string } | undefined;
      const json = this.gate ? this.gate.load(cellKey, own?.doc) : own?.doc;
      const en = json !== undefined ? (JSON.parse(json) as CellDoc).enabled : undefined;
      if (en && typeof en === 'object') rows = { ...en };
      this.dropWalkedHides(cellKey, rows ?? undefined);
    } catch (err) {
      log('error', 'world.cell_peek_failed', { cellKey, error: String(err) });
      return undefined; // not kept: the next peek tries again
    }
    this.enabledPeek.set(cellKey, rows);
    return rows ?? undefined;
  }

  /** Finding 498 (OT3-1882): one container's row, for reading only, WITHOUT loading its cell into the
   *  cache (a join asks for a handful of chests in cells the character is not in). */
  peekContainer(cellKey: string, refKey: string): CellDoc['containers'][string] | undefined {
    const cached = this.cache.get(cellKey);
    if (cached) return cached.containers[refKey];
    try {
      const own = this.db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(cellKey) as { doc: string } | undefined;
      const json = this.gate ? this.gate.load(cellKey, own?.doc) : own?.doc;
      return json !== undefined ? (JSON.parse(json) as CellDoc).containers?.[refKey] : undefined;
    } catch (err) {
      log('error', 'world.cell_peek_failed', { cellKey, error: String(err) });
      return undefined;
    }
  }

  /** Does this cell already have a document (loaded, or stored)? Answers without creating
   *  one, which get() would: the far-enable budget charges only cells that would be NEW. */
  has(cellKey: string): boolean {
    if (this.cache.has(cellKey)) return true;
    return this.db.prepare('SELECT 1 FROM cells WHERE cellKey = ?').get(cellKey) !== undefined;
  }

  /** OT3-3142: `copies` names every character's copy the change touched (NO_COPIES: none; celltext.ts). Left out, any
   *  may have been: right for every caller, and slow in a room thousands have looted. Say it only where all are known. */
  markDirty(cellKey: string, copies?: readonly Copy[]): void {
    this.dirty.add(cellKey);
    this.text.drop(this.cache.get(cellKey), copies);
    this.touch(cellKey);
  }

  // OT3-452: A CHANGE COUNTER PER CELL, for caches of what a doc renders to (worldstate.ts keeps
  // the shared base of each cell's WorldCellState). Every markDirty bumps it, and so does every
  // op on the cell's world lane (worldstate.ts enqueue), before and after it runs; a reload or a
  // rollback hands out a new doc object, which a cache also compares. A doc changed with no
  // markDirty is a persistence bug already (evictClean drops a clean cell's unwritten change).
  private readonly gens = new Map<string, number>();
  generation(cellKey: string): number { return this.gens.get(cellKey) ?? 0; }
  // OT3-573: only a CACHED cell has a generation worth keeping: a cache of an uncached cell's
  // render cannot exist (the next get() is a new doc object, which the cache also compares). Every
  // op enqueued on a client-named cell touched it before validation, so invented keys grew this
  // map for the life of the process.
  touch(cellKey: string): void {
    if (!this.cache.has(cellKey)) { this.gens.delete(cellKey); return; }
    this.gens.set(cellKey, (this.gens.get(cellKey) ?? 0) + 1);
  }
  /** OT3-573: entries in the generation map (tests). */
  get generationCount(): number { return this.gens.size; }

  /** OT3-102: drop a cell from the cache once it is on disk. Only a CLEAN cell goes (a dirty
   *  one still has unwritten deltas), and only the world queue may call this -- every mutation
   *  of a cached doc (storeMemberVar included) runs in that queue, so none can hold the doc
   *  across the eviction. The next get() reloads the row. */
  evictClean(cellKey: string): boolean {
    if (this.dirty.has(cellKey) || !this.textHolds(cellKey)) return false;
    this.savedTaken.delete(cellKey);
    this.gens.delete(cellKey); // the next get() is a new doc object
    const gone = this.cache.delete(cellKey);
    if (gone) this.gate?.evicted(cellKey); // OT3-503 slice 7: an origin hands the hub cell's lease back
    return gone;
  }

  /** OT3-3142: is the kept text of this room what the room holds? If not, somebody changed a copy without naming it, and the
   *  last write may have an old one: what is in memory counts, and is written at the next sweep. */
  textHolds(cellKey: string): boolean {
    const doc = this.cache.get(cellKey);
    const stale = doc && this.text.stale(doc);
    if (!stale) return true;
    log('error', 'world.cell_text_stale', { cellKey, where: stale });
    this.markDirty(cellKey);
    return false;
  }

  /** OT3-3142: the copies of people long away go from a room that is never empty too (get() drops them only as it reads the
   *  room; the same rule), and what is kept of its text is looked over. Once a day, on the cell's own lane (server.ts). */
  tidyLoaded(cellKey: string): number {
    const doc = this.cache.get(cellKey);
    if (!doc) return 0;
    this.textHolds(cellKey);
    if (!this.charIdle || (this.gate && !this.gate.mayWrite(cellKey))) return 0;
    const seen = new Map<string, boolean>(); // each character is asked for once, not once per chest
    const idle = (c: string): boolean => { let i = seen.get(c); if (i === undefined) seen.set(c, i = this.charIdle!(c)); return i; };
    const n = pruneIdleViews(doc, idle);
    if (n > 0) {
      log('info', 'world.cell_pruned_idle', { cellKey, idleViews: n, orphanRows: 0 });
      this.markDirty(cellKey);
    }
    return n;
  }
  loadedCells(): string[] { return [...this.cache.keys()]; }

  /** OT3-98: what a cell looked like before an op, so a throwing op can be undone. Cheap for a
   *  cell that is not loaded (nothing to capture). */
  snapshotCell(cellKey: string): { json: string; dirty: boolean } | undefined {
    const doc = this.cache.get(cellKey);
    if (!doc) return undefined;
    if (this.text.undoDue(doc)) this.textHolds(cellKey); // OT3-3142: (an old text marks the room dirty: `dirty` is read after it)
    return { json: this.text.make(doc, true), dirty: this.dirty.has(cellKey) };
  }

  /** Undo a throwing op: the cell goes back to its snapshot, or, if it was not loaded before the
   *  op, out of the cache (it reloads from disk, which the op never reached). */
  restoreCell(cellKey: string, snap: { json: string; dirty: boolean } | undefined): void {
    this.touch(cellKey);
    this.enabledPeek.delete(cellKey); // OT3-723
    if (!snap) { this.cache.delete(cellKey); this.dirty.delete(cellKey); this.savedTaken.delete(cellKey); return; }
    this.cache.set(cellKey, JSON.parse(snap.json) as CellDoc);
    if (snap.dirty) this.dirty.add(cellKey); else this.dirty.delete(cellKey);
  }

  /** Finding 2528: is there something of this cell that is not on disk yet (a write that failed as well)? */
  unwritten(cellKey: string): boolean { return this.dirty.has(cellKey); }

  /** Finding 2590: the rooms somebody has walked between with a pack or an owner (a bought pack animal, a trader with his stock) since they were last
   *  written. An item move writes its own room at once: the room the animal had left was on disk without it, the one it had come to was not, and
   *  a server killed before the sweep had lost it with all it carried (or had it in both). So one of them is never written without the others. */
  private readonly walked = new Map<string, Set<string>>();
  /** In the same turn as the rows are moved, after both rooms were marked dirty. Writes nothing by itself. */
  walkedBetween(a: string, b: string): void {
    if (a === b) return;
    for (const [x, y] of [[a, b], [b, a]] as const) {
      const with_ = this.walked.get(x);
      if (with_) with_.add(y); else this.walked.set(x, new Set([y]));
    }
  }
  /** The unwritten ones of `cellKeys`, and every unwritten room that goes to disk with them. */
  private together(cellKeys: readonly string[]): string[] {
    const all = new Set(cellKeys.filter((k) => this.dirty.has(k)));
    for (const k of all) for (const o of this.walked.get(k) ?? []) all.add(o); // (a Set goes on over what is added meanwhile)
    return [...all].filter((k) => this.dirty.has(k));
  }
  private writtenTogether(cellKeys: readonly string[]): void {
    if (cellKeys.some((k) => this.dirty.has(k))) return; // they were not written: they still belong together
    for (const k of cellKeys) this.walked.delete(k);
  }

  /** OT3-3767: places whose last write failed (playerstore.ts failedWrites). */
  private readonly failed = new Set<string>();
  /** How many places a stop now would lose something of; the world's own numbers (globals, the count of the dead) are one more. */
  failedWrites(): number {
    for (const k of this.failed) if (!this.dirty.has(k)) this.failed.delete(k);
    return this.failed.size + (this.globalFailed || this.killFailed.size > 0 ? 1 : 0);
  }

  async flushKey(cellKey: string): Promise<void> {
    const keys = this.together([cellKey]);
    if (keys.length < 2) return timeFlush('cells', async () => this.writeKey(cellKey));
    try {
      await timeFlush('cells', async () => tx(this.db, () => { for (const k of keys) this.writeKey(k, true); }));
      this.writtenTogether(keys);
    } catch (err) { // rolled back: all of them are unwritten again
      for (const k of keys) { this.dirty.add(k); this.failed.add(k); this.savedTaken.delete(k); }
      log('error', 'world.cells_together_failed', { cells: keys, error: String(err) });
    }
  }

  private writeKey(cellKey: string, rethrow = false, wrote?: (c: RedoCell) => void): void {
    if (!this.dirty.delete(cellKey)) return;
    this.failed.delete(cellKey);
    this.enabledPeek.delete(cellKey); // OT3-723
    const doc = this.cache.get(cellKey);
    if (!doc) return;
    // OT3-503 slice 7: a hub cell this layer serves as a COPY is never written (not the shared
    // doc, not this world's row). Its changes stay in memory until the cell unloads; clean, so it
    // can unload and reload the origin's state.
    if (this.gate && !this.gate.mayWrite(cellKey)) return;
    // OT3-508: the doc and its pickup rows land together (a savepoint nests in a caller's tx).
    this.db.exec('SAVEPOINT cell_write');
    try {
      const hubEpoch = this.gate?.writeEpoch?.(cellKey);
      if (hubEpoch !== undefined) doc.hubEpoch = hubEpoch;
      const json = this.text.written(doc, (where) => log('error', 'world.cell_text_stale', { cellKey, where }));
      metrics.persistDocBytes.observe({ store: 'cells' }, json.length);
      if (json.length > CellStore.LARGE_RECORD && !this.largeSaid.has(cellKey)) {
        this.largeSaid.add(cellKey);
        log('warn', 'world.cell_record_large', { cellKey, bytes: json.length, things: Object.keys(doc.placed).length });
      }
      this.db.prepare('INSERT OR REPLACE INTO cells (cellKey, doc) VALUES (?, ?)').run(cellKey, json);
      const rows = this.syncTaken(cellKey, doc);
      wrote?.({ key: cellKey, doc: json, taken: [...takenSet(doc.taken)] });
      this.db.exec('RELEASE cell_write');
      metrics.persistRows.inc({ store: 'cells' }, 1 + rows);
      this.gate?.wrote(cellKey, () => this.text.make(doc, true)); // OT3-503 slice 7: the origin publishes
    } catch (err) {
      try { this.db.exec('ROLLBACK TO cell_write'); this.db.exec('RELEASE cell_write'); } catch { /* the tx is gone already */ }
      this.savedTaken.delete(cellKey); // not known any more: re-read at the next write
      this.dirty.add(cellKey);
      this.failed.add(cellKey);
      log('error', 'world.cell_flush_failed', { cellKey, error: String(err) });
      if (rethrow) throw err;
      metrics.persistFlushFailed.inc({ store: 'cells' }); // OT3-1714: swallowed here, so timeFlush never counts it
    }
  }

  /** OT3-508: brings the cell's `taken` rows in line with `doc.taken`, writing only the
   *  difference from what is known to be on disk. Run inside the caller's transaction; the
   *  caller drops savedTaken for the cell if that transaction does not commit. Returns rows written. */
  private syncTaken(cellKey: string, doc: CellDoc): number {
    let saved = this.savedTaken.get(cellKey);
    if (!saved) saved = takenSet(readTakenRows(this.db, cellKey));
    const now = takenSet(doc.taken);
    let n = 0;
    if (now.size || saved.size) {
      const ins = this.db.prepare('INSERT OR IGNORE INTO taken (cellKey, refKey, charId) VALUES (?, ?, ?)');
      const del = this.db.prepare('DELETE FROM taken WHERE cellKey = ? AND refKey = ? AND charId = ?');
      for (const k of now) if (!saved.has(k)) { const i = k.indexOf(TAKEN_SEP); ins.run(cellKey, k.slice(0, i), k.slice(i + 1)); n++; }
      for (const k of saved) if (!now.has(k)) { const i = k.indexOf(TAKEN_SEP); del.run(cellKey, k.slice(0, i), k.slice(i + 1)); n++; }
    }
    if (this.cache.has(cellKey)) this.savedTaken.set(cellKey, now); else this.savedTaken.delete(cellKey);
    return n;
  }

  /** OT3-278 (persist/atomic.ts): writes the dirty cells among `cellKeys` AND an intent row
   *  holding `players` (staged player writes, JSON) in ONE world.db transaction. Returns the intent
   *  id (undefined when there was no player side). Throws, with the cells dirty again, on failure.
   *  `wrote` is told each cell row it wrote (the redo record atomic.ts keeps in players.db).
   *
   *  OT3-954: synchronous NORMAL like every other commit -- no fsync on the event loop. It was FULL
   *  (the commit on the platter before players.db is touched); in s463 that one fsync held the
   *  world's loop ~14 s on a loaded disk. The ordering it bought is now kept by the redo record
   *  and the deferred record cleanup in atomic.ts, whose fsyncs run on the disk worker. */
  commitWithIntent(cellKeys: readonly string[], why: string, players: string | undefined, wrote?: (c: RedoCell) => void): number | undefined {
    const keys = this.together(cellKeys);
    let id: number | undefined;
    try {
      tx(this.db, () => {
        for (const k of keys) this.writeKey(k, true, wrote);
        if (players !== undefined) {
          id = Number(this.db.prepare('INSERT INTO intent (at, why, players) VALUES (?, ?, ?)').run(Date.now(), why, players).lastInsertRowid);
        }
      });
    } catch (err) {
      for (const k of keys) { this.dirty.add(k); this.failed.add(k); this.savedTaken.delete(k); }
      throw err;
    }
    this.writtenTogether(keys);
    return id;
  }

  deleteIntent(id: number): void {
    this.db.prepare('DELETE FROM intent WHERE id = ?').run(id);
  }

  /** OT3-954: drops the intent rows whose both sides are known to be on the platter. */
  deleteIntents(ids: readonly number[]): void {
    if (!ids.length) return;
    tx(this.db, () => { const del = this.db.prepare('DELETE FROM intent WHERE id = ?'); for (const id of ids) del.run(id); });
  }

  /** OT3-954: the highest intent id this file ever committed (AUTOINCREMENT keeps it after the
   *  rows go). A redo record above it is a commit a power cut took back from this file. */
  intentHighWater(): number {
    const r = this.db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'intent'").get() as { seq: number } | undefined;
    return Number(r?.seq ?? 0);
  }

  /** OT3-954: this world.db's identity (the key of its redo records in the shared players.db). */
  get worldKey(): string {
    return this.ident ??= (this.db.prepare('SELECT world FROM ident WHERE id = 1').get() as { world: string }).world;
  }
  private ident: string | undefined;

  /** OT3-954: the netId ceiling held in memory (every id ever handed out is below it). */
  get netIdCeilingNow(): number {
    return this.netIdCeiling;
  }

  /** OT3-954, boot only: writes back cell rows a power cut took from this file (redo records,
   *  oldest first), in ONE transaction that also moves the intent high-water past them so no id
   *  is reused. Raw rows, exactly what commitWithIntent wrote: no gate, no cache (dropped for
   *  those cells; the next get() reads the row). Raises the netId ceiling past every id they hold. */
  applyRedo(records: readonly { seq: number; ceiling: number; cells: readonly RedoCell[] }[]): void {
    if (!records.length) return;
    const top = Math.max(...records.map((r) => r.seq));
    const ceiling = Math.max(...records.map((r) => r.ceiling));
    tx(this.db, () => {
      const put = this.db.prepare('INSERT OR REPLACE INTO cells (cellKey, doc) VALUES (?, ?)');
      const clear = this.db.prepare('DELETE FROM taken WHERE cellKey = ?');
      const ins = this.db.prepare('INSERT OR IGNORE INTO taken (cellKey, refKey, charId) VALUES (?, ?, ?)');
      for (const r of records) {
        for (const c of r.cells) {
          put.run(c.key, c.doc);
          clear.run(c.key);
          for (const t of c.taken) { const i = t.indexOf(TAKEN_SEP); ins.run(c.key, t.slice(0, i), t.slice(i + 1)); }
          this.cache.delete(c.key); this.dirty.delete(c.key); this.savedTaken.delete(c.key); this.enabledPeek.delete(c.key);
        }
      }
      const hw = this.db.prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = 'intent' AND seq < ?").run(top, top);
      if (Number(hw.changes) === 0 && this.intentHighWater() < top) {
        this.db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES ('intent', ?)").run(top);
      }
    });
    this.globalLoaded = this.globalLoaded.then(() => {
      if (ceiling <= this.netIdCeiling) return;
      this.netIdCeiling = ceiling;
      this.nextNetId = Math.max(this.nextNetId, ceiling);
      this.writeGlobal();
    });
  }

  pendingIntents(): { id: number; why: string; players: string }[] {
    return this.db.prepare('SELECT id, why, players FROM intent ORDER BY id').all() as { id: number; why: string; players: string }[];
  }

  /** False when something it took up is not on the disk now (finding 2811: then no made record may be taken for unused). */
  async flushAll(): Promise<boolean> {
    let all = true;
    // OT3-92: one transaction per sweep -- one fsync instead of one per cell, and a crash
    // mid-sweep leaves the previous sweep's rows whole.
    const keys = [...this.dirty];
    try {
      await timeFlush('cells', async () => {
        tx(this.db, () => { for (const key of keys) this.writeKey(key); });
        if (keys.some((key) => this.dirty.has(key))) all = false; // a refused room is marked again (writeKey)
        // Finding 2590: in the same turn as the commit. Also when one room was refused: every other one is on disk, so writing that one later completes
        // the walk, and a room that is refused for good must not hold back the item moves of all it was ever tied to.
        this.walked.clear();
      });
    } catch (err) {
      all = false;
      for (const key of keys) { this.dirty.add(key); this.failed.add(key); this.savedTaken.delete(key); } // rolled back: every key is unwritten again
      log('error', 'cells.sweep_failed', { error: String(err) });
    }
    for (const ref of [...this.killFailed]) this.writeKill(ref); // OT3-1707
    if (this.globalFailed) this.writeGlobal(); // OT3-1707: a failed write is retried, not forgotten
    await this.globalWrite; // kills / shared quest state must be on disk too
    void checkpointSoon(this.db); // OT3-954: off the event loop (persist/sqlite.ts, the disk worker)
    return all && !this.globalFailed && this.killFailed.size === 0;
  }

  async close(): Promise<void> {
    clearInterval(this.sweepTimer);
    await this.flushAll();
    // OT3-954: shutdown only -- the loop has nothing left to serve. Folds the WAL back now (the sweeps
    // leave it to the disk worker), so the files a stopped world leaves are one .db each.
    checkpoint(this.db);
  }

  /** The underlying database (persist/atomic.ts syncs it off the loop, OT3-954). */
  get database(): DatabaseSync { return this.db; }
}

/** OT3-278: drop what `gone` characters left in a cell doc (their pickups, container
 *  copies/views and follows). Returns how many entries went. */
export function pruneCharacters(doc: CellDoc, gone: (charId: string) => boolean): number {
  let n = 0;
  for (const [key, ids] of Object.entries(doc.taken ?? {})) {
    const keep = ids.filter((id) => !gone(id));
    n += ids.length - keep.length;
    if (keep.length === 0) delete doc.taken![key];
    else if (keep.length !== ids.length) doc.taken![key] = keep;
  }
  for (const [key, ids] of Object.entries(doc.unlocked ?? {})) {
    const keep = ids.filter((id) => !gone(id));
    n += ids.length - keep.length;
    if (keep.length === 0) delete doc.unlocked![key];
    else if (keep.length !== ids.length) doc.unlocked![key] = keep;
  }
  for (const [key, ids] of Object.entries(doc.disarmed ?? {})) {
    const keep = ids.filter((id) => !gone(id));
    n += ids.length - keep.length;
    if (keep.length === 0) delete doc.disarmed![key];
    else if (keep.length !== ids.length) doc.disarmed![key] = keep;
  }
  for (const c of Object.values(doc.containers)) {
    if (!c.views) continue;
    for (const id of Object.keys(c.views)) if (gone(id)) { delete c.views[id]; n++; }
    if (Object.keys(c.views).length === 0) delete c.views;
  }
  for (const [key, byChar] of Object.entries(doc.stuckArrows ?? {})) { // OT3-1063 (finding 295)
    for (const id of Object.keys(byChar)) if (gone(id)) { delete byChar[id]; n++; }
    if (Object.keys(byChar).length === 0) delete doc.stuckArrows![key];
  }
  for (const [key, byChar] of Object.entries(doc.leftOn ?? {})) { // finding 1721
    for (const id of Object.keys(byChar)) if (gone(id)) { delete byChar[id]; n++; }
    if (Object.keys(byChar).length === 0) delete doc.leftOn![key];
  }
  for (const [key, id] of Object.entries(doc.homes ?? {})) { // finding 2363: then the account of whoever laid it down says whose it is
    if (gone(id)) { delete doc.homes![key]; n++; }
  }
  for (const [key, id] of Object.entries(doc.homesBy ?? {})) if (gone(id)) { delete doc.homesBy![key]; n++; }
  for (const [key, rows] of Object.entries(doc.fought ?? {})) { // OT3-3268
    for (const r of rows) for (const id of Object.keys(r.by)) if (gone(id)) { delete r.by[id]; n++; }
    doc.fought![key] = rows.filter((r) => Object.keys(r.by).length > 0);
    if (doc.fought![key]!.length === 0) delete doc.fought![key];
  }
  if (doc.follows) {
    for (const [ref, f] of Object.entries(doc.follows)) if (gone(f.charId)) { delete doc.follows[ref]; n++; }
  }
  for (const [key, by] of Object.entries(doc.farBodies ?? {})) { // finding 1143
    for (const id of Object.keys(by)) if (gone(id)) { delete by[id]; n++; }
    if (Object.keys(by).length === 0) delete doc.farBodies![key];
  }
  for (const d of Object.values(doc.actorDeaths ?? {})) { // finding 1720
    for (const id of Object.keys(d.paid ?? {})) if (gone(id)) { delete d.paid![id]; n++; } // finding 1841
    for (const id of Object.keys(d.gifts ?? {})) if (gone(id)) { delete d.gifts![id]; n++; } // finding 1621
    if (!d.by?.some(gone)) continue;
    n += d.by.length;
    d.by = d.by.filter((id) => !gone(id));
    n -= d.by.length;
  }
  for (const [key, fc] of Object.entries(doc.forkCorpses ?? {})) { // OT3-1063 (finding 069)
    const keep = fc.chars.filter((id) => !gone(id));
    for (const id of Object.keys(fc.views ?? {})) if (gone(id)) delete fc.views![id];
    for (const id of Object.keys(fc.gifts ?? {})) if (gone(id)) delete fc.gifts![id];
    for (const id of Object.keys(fc.laid ?? {})) if (gone(id)) delete fc.laid![id];
    for (const id of Object.keys(fc.since ?? {})) if (gone(id)) delete fc.since![id];
    n += fc.chars.length - keep.length;
    if (keep.length === 0) delete doc.forkCorpses![key];
    else fc.chars = keep;
  }
  return n;
}

/** OT3-399: the container copies (OT3-82 views) of characters idle for a long time go back to the
 *  shared row: a returning character finds the container as everyone else does, and a town's
 *  chests stop carrying one copy per character that ever opened them. NEVER a personal stash
 *  (`stash`: the copy IS the character's belongings) nor a player-placed container (`placed`),
 *  never an unknown character (idle() answers false), and never a copy holding anything the
 *  shared row does not (heldBeyond): that is what the character PUT there, their storage in a
 *  town barrel, and dropping it would destroy it. A copy that only lacks what they took goes.
 *  Returns how many views went. */
export function pruneIdleViews(doc: CellDoc, idle: (charId: string) => boolean): number {
  let n = 0;
  for (const [key, c] of Object.entries(doc.containers)) {
    if (!c.views || c.stash || key in doc.placed) continue;
    for (const [id, v] of Object.entries(c.views)) {
      if (idle(id) && !heldBeyond(v.items, v.roll ?? c.items)) { delete c.views[id]; n++; }
    }
    if (Object.keys(c.views).length === 0) delete c.views;
  }
  return n;
}

/** OT3-399: does `view` hold any whole entry (id plus item state) more times than `shared` does?
 *  Anything unreadable counts as yes: the caller then keeps the copy. */
function heldBeyond(view: ContainerItems, shared: ContainerItems): boolean {
  if (!Array.isArray(view) || !Array.isArray(shared)) return true;
  const entry = (i: ContainerItems[number]) => entryKey(i, false); // OT3-969: its states included
  const have = new Map<string, number>();
  for (const i of shared) if (i.n > 0) have.set(entry(i), (have.get(entry(i)) ?? 0) + i.n);
  for (const i of view) {
    if (!(i.n > 0)) continue;
    const left = (have.get(entry(i)) ?? 0) - i.n;
    if (left < 0) return true;
    have.set(entry(i), left);
  }
  return false;
}

/** OT3-399: container rows of net refs (`n:`, a levelled spawn's loot) whose actor is neither placed
 *  nor recorded dead: what a death expiry left behind in a doc written before liveDeaths dropped
 *  the row with it. A player-dropped container is `placed`, so it stays. Returns how many went. */
export function pruneOrphanNetRows(doc: CellDoc): number {
  let n = 0;
  for (const key of Object.keys(doc.containers)) {
    if (!key.startsWith('n:') || key in doc.placed || doc.actorDeaths?.[key] !== undefined) continue;
    delete doc.containers[key];
    n++;
  }
  return n;
}

/** OT3-1861 (finding 417): a container row rolled by the server before this fix kept the content
 *  file's spelling (`Misc_SoulGem_Lesser`). The engine names every item in lower case, so no take
 *  ever matched that row, and it is kept for 30 game days (a merchant's levelled stock until sold).
 *  Brought to the engine's spelling when the cell loads; the same item under both is one entry.
 *  A minted record (`Generated:`) keeps its id. Returns how many entries changed. */
export function lowerRowIds(doc: CellDoc): number {
  let n = 0;
  const lower = <T extends { id: string; n: number; st?: ItemStateDoc[] }>(items: T[] | undefined): void => {
    if (!Array.isArray(items) || !items.some((i) => i.id !== i.id.toLowerCase() && !i.id.startsWith('Generated:'))) return;
    const out = new Map<string, T>();
    for (const i of items) {
      const id = i.id.startsWith('Generated:') ? i.id : i.id.toLowerCase();
      if (id !== i.id) { i.id = id; n++; }
      const have = out.get(id);
      if (!have) { out.set(id, i); continue; }
      have.n += i.n;
      if (i.st) have.st = [...(have.st ?? []), ...i.st];
    }
    items.splice(0, items.length, ...out.values());
  };
  for (const c of Object.values(doc.containers)) {
    lower(c.items); lower(c.origin); lower(c.restock);
    for (const e of c.levStock ?? []) lower(e.got);
    for (const v of Object.values(c.views ?? {})) { lower(v.items); lower(v.roll); }
  }
  return n;
}

/** OT3-399: a character's container copy (OT3-82 views) that holds exactly what the shared row
 *  holds shows that character nothing the shared row would not, so it is dropped when the cell
 *  loads: copies made by a look-and-put-back, or by a take the character later returned, no
 *  longer pile up per character for the life of the world. Compared as a multiset of whole
 *  entries (id, count and any item state). Returns how many views went. */
export function pruneRedundantViews(doc: CellDoc): number {
  // OT3-969: entryKey, not JSON.stringify with a key list: that list filtered the nested state
  // stacks too, so a copy holding a filled gem compared equal to a row holding an empty one.
  const key = (items: ContainerItems) => !Array.isArray(items) ? undefined : items.filter((i) => i.n > 0).map((i) => entryKey(i)).sort().join('\n');
  let n = 0;
  for (const c of Object.values(doc.containers)) {
    if (!c.views) continue;
    const shared = key(c.items);
    if (shared === undefined) continue;
    // Finding 1843: a plant's copy comes from its owner's own roll (`roll`), not from this row. Picked bare beside a row that grew
    // empty (one plant in six) it was "the same", went when the picker walked away, and stood there full again at once.
    for (const [id, v] of Object.entries(c.views)) if (!v.roll && key(v.items) === shared) { delete c.views[id]; n++; }
    if (Object.keys(c.views).length === 0) delete c.views;
  }
  return n;
}
