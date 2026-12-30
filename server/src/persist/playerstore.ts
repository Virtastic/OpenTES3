// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Per-player persistence (M2): in-memory canonical doc + dirty flag, write-behind to
// <dataDir>/players/<nameLower>.json via atomic tmp+fsync+rename. Flush points per
// PROTOCOL.md: cell change, level-up, equipment (10 s debounce), logout, SIGTERM/SIGUSR1,
// plus a 45 s staggered sweep. Position coords are refreshed from the live pose at flush
// time so move frames never dirty the doc.

import { existsSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { checkpoint, checkpointSoon, openDb, tx } from './sqlite';
import { eraseCharMail } from './mailstore';
import { metrics } from '../metrics';
import { contentIndexMap, remapRefKey, sameContentList } from '../proto/ref';
import { eraseMapTiles } from '../core/maptiles';
import { behindTheRecord, layState, takeKey } from '../core/opentakes';
import type { Spot } from '../core/comeback';
import type { StandingGift } from '../core/standinggifts';
import type { LawTalk } from '../core/lawtalk';

const PLAYER_MIGRATIONS = [
  {
    name: '001-players',
    up: (db: DatabaseSync) => {
      // key is the character id. The doc is stored whole: it is a snapshot the game reads and
      // writes as a unit, and splitting inventory/journal into tables would buy nothing but
      // join cost on the hottest write path in the server.
      db.exec(`CREATE TABLE players (
        key TEXT PRIMARY KEY,
        doc TEXT NOT NULL
      )`);
    },
  },
  {
    // A DELETION OUTLIVES THE PROCESSES THAT STILL HOLD THE DOC. Every world has the store
    // open and caches whole docs; the gateway deleting a character cleared only its own cache,
    // and a world the character was a guest in wrote the doc straight back at its next flush
    // -- a row with no slot pointing at it. The tombstone tells any flush to drop the doc
    // instead. Lifted when a NEW character takes the key (chargen begins under it).
    name: '002-erased',
    up: (db: DatabaseSync) => { db.exec('CREATE TABLE erased (key TEXT PRIMARY KEY, at INTEGER NOT NULL)'); },
  },
  {
    // OT3-41: ONE WORLD. positions was keyed by world id (priv- worlds, the old public one);
    // each character now keeps one entry, the place they last stood, under WORLD_ID.
    name: '003-one-world-positions',
    up: (db: DatabaseSync) => {
      const rows = db.prepare(`SELECT key, doc FROM players WHERE json_extract(doc, '$.positions') IS NOT NULL`)
        .all() as { key: string; doc: string }[];
      const write = db.prepare('UPDATE players SET doc = ? WHERE key = ?');
      let before = 0; let after = 0;
      for (const r of rows) {
        const doc = JSON.parse(r.doc) as PlayerDoc;
        const last = mostRecentPosition(doc.positions ?? {});
        if (last) before++;
        doc.positions = last ? { [WORLD_ID]: last } : {};
        if (last) { doc.position = { cellKey: last.cellKey, x: last.x, y: last.y, z: last.z }; after++; }
        write.run(JSON.stringify(doc), r.key);
      }
      log('info', 'players.positions_migrated', { docs: rows.length, before, after });
    },
  },
  {
    // OT3-184: point-in-time restore. A copy of the doc as flushed, at most one per character
    // per SNAPSHOT_EVERY_MS, kept SNAPSHOT_TTL_MS.
    name: '004-snapshots',
    up: (db: DatabaseSync) => {
      db.exec(`CREATE TABLE snapshots (key TEXT NOT NULL, ts INTEGER NOT NULL, doc TEXT NOT NULL,
        PRIMARY KEY (key, ts))`);
    },
  },
  {
    // OT3-278: a character's FACTS get their own rows, one per (character, cell), so a flush
    // rewrites the cells that changed instead of the whole doc. Facts are the biggest and
    // fastest-growing field (then capped at 512 cells x 256 refs: ~15 MB of JSON), and the whole-doc
    // rewrite measured 22 ms for a 1 MB doc and 390 ms for 15 MB, all on the event loop.
    // player_rev stamps every write, so a boot-time intent replay (persist/atomic.ts) never
    // writes an older image over a doc another world has written since.
    //
    // Reversible by restoring the backup `before` takes (players.db.pre-005-<ts>), and readable
    // by an older build without loss: a doc whose JSON has no `facts` key loads its rows, and a
    // doc whose JSON HAS one (an older build, a tool, a restored snapshot) is the truth and
    // replaces its rows at its next write (loadFacts).
    name: '005-player-facts',
    before: (db: DatabaseSync, path: string) => {
      const n = (db.prepare("SELECT count(*) AS n FROM players WHERE json_type(doc, '$.facts') = 'object'").get() as { n: number }).n;
      if (!n || path === ':memory:') return;
      const file = `${path}.pre-005-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      db.prepare('VACUUM INTO ?').run(file);
      log('warn', 'players.migration_backup', { file, docsWithFacts: n,
        restore: 'stop the server, replace players.db with this file (delete players.db-wal/-shm), start an OLDER build' });
    },
    up: (db: DatabaseSync) => {
      const t0 = Date.now();
      db.exec('CREATE TABLE player_facts (key TEXT NOT NULL, cell TEXT NOT NULL, facts TEXT NOT NULL, PRIMARY KEY (key, cell))');
      db.exec('CREATE TABLE player_rev (key TEXT PRIMARY KEY, rev INTEGER NOT NULL)');
      const moved = splitFactsSql(db);
      log('info', 'players.facts_split', { ...moved, ms: Date.now() - t0 });
    },
  },
  {
    // OT3-650: mail with attachments. The attachments are held HERE, in players.db, so taking
    // them off the sender's doc (or onto the recipient's) and writing the letter is ONE
    // transaction (PlayerStore.batchWith): a crash leaves the items in the pack or in the
    // letter, never both and never neither. `escrow` is the held items as JSON ({items, states?,
    // stolen?}), NULL once collected (or for a letter that never carried any). persist/mailstore.ts.
    name: '006-mail',
    up: (db: DatabaseSync) => {
      db.exec(`CREATE TABLE mail (
        id INTEGER PRIMARY KEY,
        to_char TEXT NOT NULL, to_name TEXT NOT NULL,
        from_char TEXT NOT NULL, from_name TEXT NOT NULL,
        sent_at INTEGER NOT NULL, expires_at INTEGER,
        subject TEXT NOT NULL, body TEXT NOT NULL,
        escrow TEXT, returned INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL DEFAULT 0
      )`);
      db.exec('CREATE INDEX mail_to ON mail (to_char)');
      db.exec('CREATE INDEX mail_from ON mail (from_char, sent_at)');
      db.exec('CREATE INDEX mail_expiry ON mail (expires_at)');
    },
  },
  {
    // OT3-954: the other half of an item move's write-ahead record (persist/atomic.ts). The cell
    // rows a commitTogether wrote into a world's world.db, written HERE in the same transaction
    // as the character side, so whichever file a power cut takes back, the other one can redo it.
    // `world` is that world.db's ident; `seq` its intent id. Dropped once both files are synced.
    name: '007-cell-redo',
    up: (db: DatabaseSync) => {
      db.exec('CREATE TABLE cell_redo (world TEXT NOT NULL, seq INTEGER NOT NULL, at INTEGER NOT NULL, why TEXT NOT NULL, cells TEXT NOT NULL, PRIMARY KEY (world, seq))');
    },
  },
  {
    // OT3-2104 (finding 723): the painted part of each character's world map, a small picture per
    // explored exterior cell (core/maptiles.ts). A new table only: an older build never reads it.
    name: '008-map-tiles',
    up: (db: DatabaseSync) => {
      db.exec('CREATE TABLE map_tiles (key TEXT NOT NULL, cell TEXT NOT NULL, px BLOB NOT NULL, PRIMARY KEY (key, cell)) WITHOUT ROWID');
    },
  },
  {
    // Finding 1812: which snapshots are past their time, without reading every row.
    name: '009-snapshots-ts',
    up: (db: DatabaseSync) => { db.exec('CREATE INDEX IF NOT EXISTS snapshots_ts ON snapshots (ts)'); },
  },
];

/** OT3-278: moves every doc's inline `facts` into player_facts rows (in SQL, no JSON parse in
 *  JS) and removes the key from the doc. Idempotent: a doc with no inline facts is untouched. */
export function splitFactsSql(db: DatabaseSync, key?: string): { docs: number; cells: number } {
  const where = `json_type(p.doc, '$.facts') = 'object'${key === undefined ? '' : ' AND p.key = ?'}`;
  const args = key === undefined ? [] : [key];
  db.prepare(`DELETE FROM player_facts WHERE key IN (SELECT p.key FROM players p WHERE ${where})`).run(...args);
  const cells = Number(db.prepare(`INSERT INTO player_facts (key, cell, facts)
    SELECT p.key, j.key, j.value FROM players p, json_each(p.doc, '$.facts') j
    WHERE ${where} AND j.type = 'object' AND j.value <> '{}'`).run(...args).changes);
  const docs = Number(db.prepare(`UPDATE players SET doc = json_remove(doc, '$.facts') WHERE key IN (SELECT p.key FROM players p WHERE ${where})`).run(...args).changes);
  return { docs, cells };
}

function hasTable(db: DatabaseSync, name: string): boolean {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;
}

/** OT3-278, for tools and tests that open players.db directly: the doc as the game sees it,
 *  its fact rows folded back in. A doc whose JSON still carries `facts` is returned as is. */
export function readFullDoc(db: DatabaseSync, key: string, json: string): PlayerDoc {
  const doc = JSON.parse(json) as PlayerDoc;
  if ('facts' in doc || !hasTable(db, 'player_facts')) return doc;
  const facts: NonNullable<PlayerDoc['facts']> = {};
  for (const r of db.prepare('SELECT cell, facts FROM player_facts WHERE key = ?').all(key) as { cell: string; facts: string }[]) {
    facts[r.cell] = JSON.parse(r.facts) as Record<string, Fact>;
  }
  if (Object.keys(facts).length) doc.facts = facts;
  return doc;
}

/** OT3-278, for tools: writes a WHOLE doc (facts inline, `facts: {}` when it has none) and drops
 *  the character's fact rows, so the inline copy is the only one. The server splits it again at
 *  its next write of the doc. Run inside the caller's transaction. */
export function writeFullDoc(db: DatabaseSync, key: string, doc: PlayerDoc): void {
  db.prepare('UPDATE players SET doc = ? WHERE key = ?').run(JSON.stringify({ ...doc, facts: doc.facts ?? {} }), key);
  if (hasTable(db, 'player_facts')) db.prepare('DELETE FROM player_facts WHERE key = ?').run(key);
}

/** OT3-278: one doc's write, computed (encoded) apart from being applied, so the intent journal
 *  (persist/atomic.ts) can record exactly what it is about to write in another database first.
 *  `wipe`: the character's fact rows are replaced wholesale by `up`; else `up`/`del` are deltas. */
export type StagedDoc = { key: string; json: string; rev: number; wipe: boolean; up: [string, string][]; del: string[]; snap?: string };

/** Applies staged writes in the CALLER's transaction. `guard`: only over an older or absent
 *  rev (the boot replay: another world may have written the doc since). Returns rows written. */
export function applyStagedRows(db: DatabaseSync, list: readonly StagedDoc[], now: number, guard = false): { written: string[]; rows: number } {
  const putDoc = db.prepare('INSERT OR REPLACE INTO players (key, doc) VALUES (?, ?)');
  const putRev = db.prepare('INSERT OR REPLACE INTO player_rev (key, rev) VALUES (?, ?)');
  const getRev = db.prepare('SELECT rev FROM player_rev WHERE key = ?');
  const wipe = db.prepare('DELETE FROM player_facts WHERE key = ?');
  const del = db.prepare('DELETE FROM player_facts WHERE key = ? AND cell = ?');
  const up = db.prepare('INSERT OR REPLACE INTO player_facts (key, cell, facts) VALUES (?, ?, ?)');
  const snap = db.prepare('INSERT OR REPLACE INTO snapshots (key, ts, doc) VALUES (?, ?, ?)');
  const written: string[] = [];
  let rows = 0;
  for (const st of list) {
    if (guard) {
      const cur = getRev.get(st.key) as { rev: number } | undefined;
      if (cur && cur.rev >= st.rev) continue;
    }
    putDoc.run(st.key, st.json);
    putRev.run(st.key, st.rev);
    if (st.wipe) wipe.run(st.key);
    for (const c of st.del) del.run(st.key, c);
    for (const [c, j] of st.up) up.run(st.key, c, j);
    if (st.snap !== undefined) snap.run(st.key, now, st.snap);
    rows += 1 + st.up.length + st.del.length;
    written.push(st.key);
  }
  return { written, rows };
}
import { WORLD_ID } from '../gateway/worlds';
import { log } from '../log';
import { timeFlush } from '../metrics';

export interface PlayerAppearanceDoc {
  race: string;
  head: string;
  hair: string;
  isMale: boolean;
  class: string;
  name: string;
  // A birthsign grants permanent abilities (Atronach's absorption, Lady's stat bonus).
  // Optional: a character may legitimately have none, and pre-existing docs have no field.
  birthsign?: string;
  // A CUSTOM class, by content: the id is an engine-minted record (Generated:0x<n>) that no
  // other engine has, so the restore rebuilds it from this. Absent for the stock classes.
  classSpec?: { name: string; description: string; specialization: string; attributes: string[]; majorSkills: string[]; minorSkills: string[] };
  // Lycanthropic FORM. The disease-like half of lycanthropy is an ESM::Spell and already
  // rides the spellbook; the form itself is a flag on NpcStats, so without this a werewolf
  // relogged as a human. Absent means human, so old docs need no migration.
  isWerewolf?: boolean;
  // The spell that grants Vampirism, when the character has one: puppets get that one spell
  // so the vampire head shows on other screens (the spellbook reaches only the avatar).
  vampireSpell?: string;
}

// Type alias (not interface) so it structurally satisfies JsLike's index signature.
export type DynamicStatDoc = {
  c: number;
  b: number;
  e?: number; // the points of `c` a running Fortify (+) or Drain (-) holds, 0 left out (settledBars)
};

export type ItemStateDoc = { n?: number; condition?: number; charge?: number; soul?: string; own?: true };

import { namesARun, type Fact } from '../phase/facts';
import type { EscortGuest, EscortWait } from '../phase/escort';
import type { WalkOrder } from '../core/walkorders';
import type { RespawnDue } from '../phase/respawndead';
import type { FollowerPack } from '../phase/followerpack';
import { beat, guardedInterval, guardedTimeout } from '../core/beat';

/** OT3-1849 (finding 436): one unanswered choice menu: the INFO that offers it, under its topic
 *  (or greeting), and the journal stage the menu belongs to. Quest and topic are lower case. A menu
 *  whose line took an item from the player (Caius's package) has no stage: quest and stage are absent.
 *  Finding 884: `item` and `left` (what the pack held after it) stand until the record's pack shows the payment. */
export type OpenMenu = { topic: string; info: string; quest?: string; stage?: number; item?: string; left?: number };

/** Finding 481: where a script placed a kill target (PlayerDoc.owedSpawns). */
/** Finding 2528: `rec` the script placed at that spot, `n` of them; `k` is on the row of the body too. */
export interface SpawnAsk { k: string; rec: string; cellKey: string; x: number; y: number; z: number; n: number }
export interface OwedSpawn { cellKey: string; x: number; y: number; z: number }

/** Finding 916: the size the owner's engine rolled for effect `e` of the item worn in slot `s`. */
export type WornRoll = { s: number; e: number; m: number };

/** Finding 1523: the item worn in slot `s` is the `k`-th best of its record in the pack. */
export type WornNth = { s: number; k: number };

/** Finding 915: a pickup of `n` x `id` (ref `r` of cell `c`) the client had not shown yet; the pack held `b` before it. Without a place: a dropped item.
 *  `st` (finding 2768): the state it lay there in. */
export type SavedTake = { c: string; r: string; id: string; n: number; b: number; st?: { condition?: number; charge?: number; soul?: string } };

export interface PlayerDoc {
  appearance?: PlayerAppearanceDoc;
  equipment?: Record<number, string>; // slot -> recordId (keys stringify in JSON; normalized on load)
  openTakes?: SavedTake[]; // finding 915: gone again within seconds; left over only by a killed server
  handing?: { at: number; items: { id: string; n: number }[] }[]; // finding 2514: what a trade, a letter or a fare took off this pack and the page has not said yet (trade.ts)
  undoneTakes?: SavedTake[]; // finding 1559: pickups the last session's end took back; until the next declaration
  wornRolls?: WornRoll[]; // finding 916: a login is not another wearing
  wornNth?: WornNth[]; // finding 1523: which of two of one kind; absent = one kind of state, or an older record
  inventory?: { id: string; n: number }[];
  // Per-item state the record id cannot express: wear, remaining enchantment charge, and
  // which soul is in a gem. Keyed by record id, positional within it, and ADVISORY -- the
  // counts above remain the authority on how much a character owns, so a wrong state costs
  // fidelity and never an item. Without this, every relog silently repaired all gear,
  // recharged every enchantment and emptied every soul gem.
  // One entry PER STACK (#234), in inventory order, each carrying its stack size `n` so the
  // walk stays aligned when a stack has no state at all ({n} alone). `own` marks a record
  // whose wear only the client can author (lockpick/probe/repair uses, torch burn: #233) --
  // the peer's copy never depletes and must not refill it.
  itemStates?: Record<string, ItemStateDoc[]>;
  stats?: {
    dynamic?: { hp: DynamicStatDoc; mp: DynamicStatDoc; ft: DynamicStatDoc };
    attributes?: Record<string, number>;
    skills?: Record<string, number>;
    level?: number;
    werewolfKills?: number; // NpcStats-only in the engine; the peer's avatar counts them (#314). This night's only (finding 590)
    reputation?: number; // 0..255, NpcStats-only in the engine: nothing else carries it across a relog
    // Skill increases counted toward the next level-up (NpcStats-only in the engine, so a relog
    // reset it to 0): `progress` is the count against iLevelUpTotal, the others set the
    // level-up dialog's attribute multipliers. Absent on a character that predates the field.
    levelProgress?: { progress: number; attributes?: Record<string, number>; specializations?: Record<string, number> };
    // OT3-278 (state F2): each skill's progress toward its next point (0..1, NpcStats-only in the
    // engine), by skill id; only non-zero ones. Absent = predates the field.
    skillProgress?: Record<string, number>;
  };
  spells?: string[];
  // OT3-278 (state F1): the timed effects running at the last save (a potion, a temple blessing,
  // an NPC's Drain or Paralysis), re-added at join with the GAME seconds they had already run
  // (`elapsed`; offline time does not count). `mags` are the rolled magnitudes, parallel to
  // `effects` (-1 = none). Capped (MAX_SAVED_ACTIVES). Absent = none / predates the field.
  actives?: { id: string; effects: number[]; mags?: number[]; elapsed: number }[];
  // OT3-278 (state F6): the selected spell or enchanted item (record ids) and the drawn stance
  // (0 nothing, 1 weapon, 2 spell), restored at join. Cosmetic; absent = nothing selected.
  selection?: { spell?: string; item?: string; stance?: number };
  // OT3-322 (H2): who put a spell in the book. 'c' = the client declared it (PlayerSpellbook),
  // 'p' = the peer reported the world gave it (a disease from a bite: AvatarEffectsBatch). A
  // spell with no entry predates the field. Only ids in `spells`; dropped with them.
  spellSrc?: Record<string, 'c' | 'p'>;
  // The Mark spell's spot: the engine's serialized cell id and a position. Lives in NpcStats
  // only, so without this Recall did nothing after a relog. One per character, not per world:
  // a cell the current world lacks never resolves, which is vanilla's "no mark" answer.
  mark?: { cell: string; x: number; y: number; z: number; rz?: number };
  position?: { cellKey: string; x: number; y: number; z: number };
  // Keyed by world id for the wire/launcher, but ONE WORLD (OT3-41): a flush keeps only this
  // world's entry, and a load takes the most recent one. `position` is the materialized view.
  positions?: Record<string, { cellKey: string; x: number; y: number; z: number; at?: string }>;
  // M6: this player's own view. Always written (even in shared mode, so a family can be
  // switched to individual later without losing history); relayed only per [sharing].
  journal?: Record<string, number>; // questId -> highest index this player reported
  // Backlog 257: the entries in the order they were earned, stamped with the world clock
  // (d = dayspassed, m = month, dm = day of month), so a relog rebuilds a dated journal
  // instead of one entry per quest all dated today. Capped; the map above stays the truth.
  // n (OT3-1063 finding 011): the speaker whose dialogue wrote the entry, when one did: a relog's
  // rebuild names them in the text (%Name), not the player.
  journalLog?: { q: string; i: number; d: number; m: number; dm: number; n?: string }[];
  // OT3-454: the journal's revision. Changed only when the journal is replaced from outside the
  // game (a moderator's /quest set or clear, a point-in-time restore). A client rejoining the
  // SAME revision keeps the stages its engine reached and sends back what the server lacks; a
  // new revision is authoritative and may move stages down. Absent = the first revision.
  journalEpoch?: string;
  // Backlog 260: exterior cells this character (or the campaign, when the map is shared)
  // has discovered, replayed on the welcome so the world map survives a relog.
  explored?: string[];
  // Finding 558: the names ShowMap marked on this character's world map, lowercased (core/mapshown.ts).
  mapShown?: string[];
  /** OT3-108: hours this character has rested/waited past the shared clock. Its own sky runs
   *  this far ahead of the world's; the world's clock never moves for a rest. */
  timeOffsetHours?: number;
  /** OT3-1063 finding 748: the world's clock (absolute game hours) when this character was last in the
   *  world, and the whole days, in hours, that passed there while they were not: those did not pass
   *  for them ([rules] offlineDays). Taken off timeOffsetHours for the calendar only (ownHours); what
   *  grows back or refills (plants, purses) still counts them. */
  clockSeenH?: number;
  awayHours?: number;
  // Economy fix 9 (binding.ts): open notable-item loot windows (record id -> until, party).
  lootWindows?: Record<string, { until: number; party: string[] }>;
  /** OT3-278: this character's own sky. A quest script's ModRegion (endgame blight, Mournhold
   *  ash) is `modRegions` (region -> chances, kept); its ChangeWeather is `weather` (region ->
   *  weather index, with the wall time it was set: it lapses after WEATHER_OVERRIDE_MS, as a
   *  vanilla ChangeWeather lasts until the region's next roll). Applied only on this
   *  character's engine (and its party followers'); the shared sky never hears it. */
  weatherOverrides?: { modRegions?: Record<string, number[]>; weather?: Record<string, { current: number; at: number }> };
  // Phase 4: character-shadowed mwscript globals — quest progress variables that must NOT
  // travel between players (see quests.ts WORLD_GLOBALS). Restored on join/world-hop.
  globals?: Record<string, number>;
  // Backlog 219: the campaign's running global scripts (Sleepers, VampireCheck...), started
  // again at join. Owned by journalTarget like the journal.
  scripts?: string[];
  /** OT3-278: the locals of those running scripts (script id -> var -> value), bounded
   *  (quests.ts MAX_SCRIPT_VAR_SCRIPTS / MAX_SCRIPT_VARS); restored with GlobalScriptsSync. */
  scriptVars?: Record<string, Record<string, number>>;
  /** Finding 469: the record each of them was started on (script id -> record id), restored with them. */
  scriptTargets?: Record<string, string>;
  /** Finding 1378 (core/calledout.ts): ref key -> a quest script's StartCombat Player that still stands, bounded. */
  calledOut?: Record<string, { cell: string; script: string; stages: Record<string, number>; foe?: string }>; // foe (finding 1478): on whom, when not on the player
  /** Finding 2260 (core/scriptmade.ts): ref key -> what their quest scripts made of a story actor (Karrod, bribed), bounded. */
  madeOf?: import('../core/scriptmade').MadeOf;
  /** Finding 1431 (core/handovers.ts): the actors another's line gave this character who did follow them (four in the retail data). */
  given?: string[];
  /** Finding 1430 (core/deathscene.ts): quest kills whose own script may not have read the death yet, and (`done`) those it has, bounded. */
  deathScenes?: { cell: string; ref: string; rec: string; at?: { x: number; y: number }; had?: Record<string, number>; to?: [string, number]; fx?: true; done?: true; again?: true }[];
  /** OT3-1982 (finding 594): the locals of the scripts on carried items (record id -> var -> value),
   *  bounded (quests.ts MAX_ITEM_VAR_ITEMS / MAX_SCRIPT_VARS); restored with GlobalScriptsSync. */
  itemVars?: Record<string, Record<string, number>>;
  /** Finding 2501 (m7.ts endWolfNight): a death has ended their time as the wolf and the page has not said yet that they are a man again: that
   *  one change back is announced at each login as well, or a reload in those seconds makes them a known werewolf for good. */
  wolfEnded?: true;
  /** OT3-278: quest items this character already has from a body: "cellKey|refKey|itemId" (capped). */
  questLoot?: string[];
  /** OT3-337: quest items from a body this character is owed (core/questloot.ts), paid when due. */
  questLootOwed?: { cell: string; ref: string; items: string[]; due: number; rec?: string }[]; // rec (finding 1389): whose body; an older server ignores it
  // Backlog 51: dialogue topics learned, re-added at join (a topic is journal knowledge and
  // follows the journal's doc). Capped; never unlearned.
  topics?: string[];
  // OT3-278 (state F4): the journal's Topics-tab entries as references (topic id, INFO id, the
  // speaker's name; never text), replayed in JournalSync.topicLog. Capped (MAX_TOPIC_LOG).
  topicLog?: { t: string; i: string; a: string }[];
  // OT3-155: how NPCs feel about THIS character after a conversation (bribe, admire, taunt),
  // by content-ref key, with the cell to replay it in. Capped (quests.ts MAX_DISPOSITIONS).
  dispositions?: Record<string, { cellKey: string; d: number; m?: number; mc?: number }>; // m: OT3-278 modifier over the shared base; mc: finding 732, the merchant's Mercantile after a line set it
  // OT3-113: this character's NPC script locals (a quest flag kept in an NPC's local var):
  // cellKey -> content-ref key -> var name -> value. Replayed in WorldCellState to them alone.
  memberVars?: Record<string, Record<string, Record<string, number>>>;
  // OT3-1849 (finding 436): dialogue choice menus this character has not answered, by speaker
  // record id. The line that opened one also wrote a journal stage or took an item, after which its
  // topic no longer offers it; the NPC opens it again at the next talk (while the quest is there).
  openMenus?: Record<string, OpenMenu>;
  // Backlog 230: content-ref keys of the NPCs this character has talked to (TalkedToPc).
  talkedTo?: string[];
  // Finding 2272: the ones whose stage line was refused, by the quest of that line: no talk with them counts as the first one before such a line is taken.
  unheard?: Record<string, string>;
  // OT3-16: skill books read (NpcStats used ids), flagged again at join so none teaches twice.
  usedBooks?: string[];
  // OT3-1596 (finding 132): the greater powers this character has used, record id -> when (absolute
  // game hours on its own clock, day * 24 + hour). A save game kept them; without this every relog
  // recharged every once-a-day power. Restored at join with mp.setUsedPowers. Capped (MAX_USED_POWERS).
  powers?: Record<string, number>;
  // OT3-1598 (finding 134): the Corprus disease's worsenings and when the next comes (absolute game
  // hours). A save game kept them; without this a relog reset them. Restored with mp.setCorprusState.
  // Finding 1782: k = worsenings of a disease that ended; what they gave stays.
  corprus?: { w?: number; next?: number; k?: number };
  // Finding 2678: their own clock when a character with Corprus was last in the world, counted as `next` is (core/corpruswait.ts).
  corprusSeenH?: number;
  // OT3-1063 (finding 096): the stage items party credit already gave this character, as
  // "<writer>|<item>" (writer: the stage's `info:`/`script:` source): one line's item is credited once,
  // whichever of the stages it writes credits it, and never again after a journal moved back. Capped.
  // Finding 465: and the counted globals, as "<writer>|global:<name>" (a Skaal stone's `stones + 1`).
  creditedItems?: string[];
  // Finding 2685 (core/carriedgold.ts): quest -> the money of an errand this character carries, fetched or by credit.
  // `back`: a friend has handed it in beside them, and it is still to be taken.
  carried?: Record<string, { n: number; back?: true }>;
  // OT3-505: the engine's stolen-items registry (item id -> owner -> count), reported by the
  // client (PlayerStolen), handed back in the join record, moved by a trade. Capped (stolen.ts).
  stolen?: { item: string; owner: string; faction?: boolean; count: number }[];
  // OT3-469: the nine quick keys (type 0 item, 1 spell, 2 magic item, 3 unassigned; id a record
  // id) and the custom map notes (cell id, world x/y, text). A save game carried both; reported
  // on change (PlayerQuickKeys / PlayerMapNotes), handed back in the join record.
  quickKeys?: { type: number; id?: string }[];
  mapNotes?: { cell: string; x: number; y: number; note: string }[];
  factions?: Record<string, { rank: number; reputation?: number; expelled?: boolean }>;
  // OT3-278: faction id -> the last VERIFIED rank, for a faction whose stored rank came from an
  // update that failed the plausibility check under [limits] factionCheck = "observe". The
  // stored rank is kept for the owner; the nameplate title shows at most the verified one.
  factionsUnverified?: Record<string, number>;
  // OT3-278 (state F7): faction reactions this character's scripts changed, 'a|b' -> value
  // (faction ids lowercased). Replayed as SetFactionReaction at join. Capped (MAX_REACTIONS).
  factionReactions?: Record<string, number>;
  bounty?: number;
  // OT3-51: this character's GetDeadCount, per base recordId (worldstate.ts ActorDeath).
  kills?: Record<string, number>;
  // OT3-174: temples and shrines this character has entered, where they arrived, and the
  // outdoor spot they walked in from (ex/ey; absent when they came from another interior
  // before ever being outside). Respawn picks the nearest. Most recent last, capped.
  shrines?: { cellKey: string; x: number; y: number; z: number; ex?: number; ey?: number }[];
  // The last temple town this character walked into a building of, and where to put
  // them back: on the doorstep outside when they came in from outdoors, else where they
  // arrived inside. Respawn prefers it over the nearest shrine.
  // `inside` (finding 2804): where that door put them down. `before` (finding 2805): the point is a
  // room; the last one of the same town before it (core/comeback.ts).
  settlement?: { name: string; cellKey: string; x: number; y: number; z: number; inside?: Spot; before?: Spot };
  // OT3-647: the outdoor side of the last door this character used (core/stuck.ts): where
  // /stuck puts them when the session has no nearer landing of its own.
  lastDoor?: { cellKey: string; x: number; y: number; z: number };
  // OT3-199/201: once-per-character reward keys already paid (daily contracts, festival gifts).
  // Most recent last, capped (MAX_CLAIMS): a dropped old key is a day or a year long gone.
  claims?: string[];
  // OT3-263: this character's world facts (phase/facts.ts): cellKey -> content-ref key -> Fact.
  // Their hash per cell is the character's phase key there. Capped per field (MAX_FACT_CELLS,
  // MAX_FACTS_PER_CELL); absent = the base world everywhere.
  facts?: Record<string, Record<string, Fact>>;
  // OT3-1063 finding 414: the escorted NPCs that still follow this character (phase/escort.ts THE
  // WAIT), by content-ref key: a copy left behind walks on when they are back.
  escortWaits?: Record<string, EscortWait>;
  // OT3-1063 finding 1476: the walks this character's quest scripts ordered (core/walkorders.ts), by content-ref key: given
  // again when a restart of the server or the simulator took them.
  walkOrders?: Record<string, WalkOrder>;
  // OT3-1063 finding 740: what the NPCs who walk, or walked, with this character carry (phase/followerpack.ts),
  // by content-ref key.
  followerPacks?: Record<string, FollowerPack>;
  // OT3-1063 finding 497: when a Respawn-flagged quest actor this character killed in a fight of their own
  // stands again for them (phase/respawndead.ts), by content-ref key.
  respawnDue?: Record<string, RespawnDue>;
  // OT3-1063 finding 2212: who stood up again for them because their quest needs him, by content-ref key. He gave them his body
  // once: the next one has on it only what they had laid on the last (these items), and what they gave him since.
  stoodUp?: Record<string, FollowerPack['items']>;
  // OT3-1063 findings 2695, 2696: the last death of one of comeback.ts's people for this character, by record id: by their `own` hand (then nobody rises) or not.
  // Dead and not in here: from before this was kept. It goes when they stand again.
  fell?: Record<string, 'own' | 'other'>;
  // OT3-1063 finding 496: escorts this character only walked along with (phase/escort.ts THE GUEST),
  // by content-ref key: the NPC goes home in their world once they have left it.
  escortGuests?: Record<string, EscortGuest>;
  // OT3-1063 finding 481: the actors this character's scripts placed that a quest stage needs dead
  // and that they have not killed yet, by record id: where to stand each one up again when its
  // private spawn went (logout, TTL, a released cell, a restart). Capped (MAX_OWED_SPAWNS).
  owedSpawns?: Record<string, OwedSpawn>;
  /** Finding 2528: whom a script asked for and its quest has counted, until a simulator has named the body and the place is written. */
  spawnAsks?: SpawnAsk[];
  // OT3-1063 finding 620: the Fight value a dialogue-started script gave an actor of a cell this
  // character was not in, by the actor's record id: that actor is this calm toward them.
  calms?: Record<string, number>;
  // OT3-265: the content list (file names, load order) every c:<index>:<contentFile> key in
  // THIS doc (facts, memberVars, dispositions, talkedTo) is written against. Stamped on every
  // flush once the world's list is known; a doc stamped under another list is remapped by
  // file name (PlayerStore.adoptContentList, and lazily on load). Absent = predates the stamp.
  keyspace?: string[];
  // OT3-278 outbox: the highest one-shot event seq applied for this character (net/outbox.ts).
  // Written in the same doc as the state those events changed, so a restart neither replays an
  // applied event nor forgets one: the client replays everything above it.
  oseq?: number;
  // OT3-278 resume reconcile: record ids whose count the SERVER changed (a trade, a container
  // take/put, a drop) since this character's last accepted inventory declaration. On a warm
  // resume the server's count wins for these, both ways; every other id is the client's.
  invSrv?: string[];
  // OT3-1063 (finding 557): items reported gained (PlayerItemAcquired) and acknowledged that no pack
  // declaration has counted yet. The live session holds them in memory (Player.pendingAcquired);
  // every write puts them beside the pack, so a process that dies has them. ON DISK ONLY: folded
  // into `inventory` when the row is read.
  // `srv` (OT3-2586): coins of a trade the server booked itself: its count until the page's next pack (invSrv).
  gains?: { id: string; n: number; srv?: true }[];
  // Finding 1161: what the server gave and neither a report nor a declaration has shown yet (core/owedgives.ts). ON DISK ONLY, as `gains`.
  owed?: { k?: string; id: string; n: number; line?: true; behind?: number }[];
  // Finding 1381: what the server gave and raised that no declaration has shown yet; counted in `inventory` and `stats`
  // already. A page that comes back with its own pack and sheet adds what it has not had (core/owedgives.ts, stageraises.ts).
  gives?: { k?: string; id: string; n: number; line?: true }[];
  raises?: { k: string; add: Record<string, number> }[];
  // Finding 1383: spells the server took out of the book that the page has not said are gone (core/bookgone.ts).
  spellsGone?: string[];
  // Finding 1385: faction credits of friends' steps the page may not have had (core/standinggifts.ts).
  standings?: StandingGift[];
  // Finding 1440: the last conversation of a wanted character, for a fine paid on a line that died (core/lawtalk.ts).
  lawTalk?: LawTalk;
  /** Finding 2530: whom they began to talk to last, and when: a server that is killed writes no dropped-talks.json. */
  lastTalk?: { ref: string; at: number };
  /** Finding 2780: they signed out on purpose, or were removed, and have not been back: a server that is killed lets nobody keep a place for them. */
  exited?: true;
  // Finding 2125: this build has had the character in the world, so the hunters its counts speak of are on record (core/stuckrepair.ts WAVES).
  huntsSeen?: true;
  // OT3-1076: a death this character is waiting out (core/deathwait.ts): when it died and when
  // the respawn is due, epoch ms. Written 'now' at the death, cleared at the respawn; a relog or a
  // restart resumes the time left from it. `untold` (finding 2600): the simulator saw the death and nobody has told it yet.
  deathWait?: { at: number; until: number; untold?: true };
  /** Finding 2601: the newest numbered change of a bar the page said that counted here (`heard`, PlayerStatsDynamic.n), and how
   *  often this character was stood up (`life`). In the record: the page says again what it numbered above `heard`, if the life is the same. */
  barClaims?: { heard: number; life: number };
  // OT3-1063 finding 1306: the story movies this character was protected in (core/storymovie.ts): movie ->
  // the night (0 for a story movie) and how often there.
  movies?: Record<string, { at: number; n: number }>;
}

/** OT3-265: rewrites every content-ref key in the doc's per-character maps through `idxMap`, IN
 *  PLACE, as CellStore's remapCellDoc does for the cell docs: a key whose file moved gets its
 *  new index, one whose file is gone is dropped (with what it held). */
export function remapPlayerDocKeys(doc: PlayerDoc, idxMap: Map<number, number>): { changed: number; dropped: number } {
  let changed = 0, dropped = 0;
  const rekey = <T>(rec: Record<string, T>): Record<string, T> => {
    const out: Record<string, T> = {};
    for (const [k, v] of Object.entries(rec)) {
      const nk = remapRefKey(k, idxMap);
      if (nk === null) { dropped++; continue; }
      if (nk !== k) changed++;
      out[nk] = v;
    }
    return out;
  };
  const perCell = <T>(all: Record<string, Record<string, T>> | undefined): void => {
    if (!all) return;
    for (const [cell, refs] of Object.entries(all)) {
      const out = rekey(refs);
      if (Object.keys(out).length) all[cell] = out; else delete all[cell];
    }
  };
  perCell(doc.facts);
  if (doc.facts && Object.keys(doc.facts).length === 0) delete doc.facts;
  perCell(doc.memberVars);
  if (doc.dispositions) doc.dispositions = rekey(doc.dispositions);
  if (doc.unheard) doc.unheard = rekey(doc.unheard);
  if (doc.escortWaits) doc.escortWaits = rekey(doc.escortWaits);
  if (doc.walkOrders) doc.walkOrders = rekey(doc.walkOrders);
  if (doc.escortGuests) doc.escortGuests = rekey(doc.escortGuests);
  if (doc.followerPacks) doc.followerPacks = rekey(doc.followerPacks);
  if (doc.respawnDue) doc.respawnDue = rekey(doc.respawnDue);
  if (doc.stoodUp) doc.stoodUp = rekey(doc.stoodUp);
  if (doc.undoneTakes) {
    doc.undoneTakes = doc.undoneTakes.flatMap((t) => { const r = remapRefKey(t.r, idxMap); if (r === null) dropped++; else if (r !== t.r) changed++; return r === null ? [] : [{ ...t, r }]; });
    if (!doc.undoneTakes.length) delete doc.undoneTakes;
  }
  if (doc.talkedTo) {
    const out: string[] = [];
    for (const k of doc.talkedTo) {
      const nk = remapRefKey(k, idxMap);
      if (nk === null) { dropped++; continue; }
      if (nk !== k) changed++;
      out.push(nk);
    }
    doc.talkedTo = out;
  }
  return { changed, dropped };
}

/** Brings `doc` into `to`: from its own stamp, else from `assumed` (the list an unstamped doc
 *  was written under), else it is taken as already in `to`. Stamps it. True when it changed. */
function moveDocTo(doc: PlayerDoc, to: readonly string[], assumed: readonly string[] | undefined): { touched: boolean; changed: number; dropped: number } {
  const from = doc.keyspace ?? assumed;
  if (sameContentList(doc.keyspace, to)) return { touched: false, changed: 0, dropped: 0 };
  doc.keyspace = [...to];
  if (!from || sameContentList(from, to)) return { touched: true, changed: 0, dropped: 0 };
  return { touched: true, ...remapPlayerDocKeys(doc, contentIndexMap(from, to)) };
}

/** OT3-265: fact keys (`c:<refnum>:<file>`) whose file index names no content plugin of
 *  `names` -- index 0 is builtin.omwscripts, which holds no refs. Such a key can only have been
 *  written in the phase scanner's numbering (Morrowind.esm = 0) by the paths fixed in a1d0e331,
 *  and never applies. tools/repair-fact-keys.ts rewrites them. */
export function provablyMiskeyedFacts(doc: Pick<PlayerDoc, 'facts'>, names: readonly string[]): number {
  let n = 0;
  for (const refs of Object.values(doc.facts ?? {})) {
    for (const k of Object.keys(refs)) {
      const m = /^c:-?\d+:(-?\d+)$/.exec(k);
      if (m && !/\.(esm|esp|omwaddon)$/i.test(names[Number(m[1])] ?? '')) n++;
    }
  }
  return n;
}

/** OT3-305: the subset of provablyMiskeyedFacts whose file index is PAST THE END of `names`: a key of
 *  a plugin since removed from the list (builds before OT3-265 never remapped character keys).
 *  It is not scanner space and tools/repair-fact-keys.ts can only report it (`unresolved`). */
export function pastListFacts(doc: Pick<PlayerDoc, 'facts'>, names: readonly string[]): number {
  let n = 0;
  for (const refs of Object.values(doc.facts ?? {})) {
    for (const k of Object.keys(refs)) {
      const m = /^c:-?\d+:(-?\d+)$/.exec(k);
      if (m && Number(m[1]) >= names.length) n++;
    }
  }
  return n;
}

export const MAX_CLAIMS = 256;

type LivePosition = { cellKey: string; x: number; y: number; z: number };

const SWEEP_MS = 45_000;
const ERASED_TTL_MS = 90 * 24 * 3_600_000; // backlog 196: erased tombstones older than this are dropped (pruneExpired)
const EQUIP_DEBOUNCE_MS = 10_000;
// OT3-278: the default flush. One-shot progress (journal, globals, topics, factions, kills,
// facts, skills, inventory) used to wait for the 45 s sweep, and a world crash lost it while
// the client, which never re-declares a one-shot, had moved on. Coalesced: every doc touched
// in the window is written in one transaction. [persist] progressFlushMs; 0 = the old sweep.
export const DEFAULT_SOON_MS = 1_500;
// One sweep transaction stops staging docs after this long and yields to the event loop
// before the next one (measured: 100 dirty 1 MB docs held the loop 740 ms in one go).
const FLUSH_SLICE_MS = 15;
/** Finding 1036: at most so many characters in one go of the 1.5 s write (about 1 ms each on a busy machine). */
const FLUSH_SLICE_DOCS = 16;
// A doc this large is logged (rate-limited) and counted: it is rewritten whole.
const DOC_WARN_BYTES = 2 * 1024 * 1024;
const SNAPSHOT_EVERY_MS = 10 * 60_000; // OT3-184: restore granularity
const SNAPSHOT_TTL_MS = 7 * 24 * 3_600_000;
const PRUNE_EVERY_MS = 3_600_000; // finding 670

/** The player's latest known position across all worlds — by `at` when the entries carry it,
 *  else the last one written. Seeds a world they have never visited; see materializePosition. */
function mostRecentPosition(
  positions: Record<string, { cellKey: string; x: number; y: number; z: number; at?: string }>,
): { cellKey: string; x: number; y: number; z: number } | undefined {
  let best: { cellKey: string; x: number; y: number; z: number; at?: string } | undefined;
  for (const p of Object.values(positions)) {
    if (!p || typeof p.cellKey !== 'string' || p.cellKey === '') continue;
    if (!best || (p.at ?? '') >= (best.at ?? '')) best = p;
  }
  return best;
}

/**
 * Name, level and last cell of each character, for the dashboard's account list.
 *
 * Straight off disk and never through a PlayerStore: the worlds write these docs from other
 * processes, and a second store's cache and sweep could write a stale copy back. json_extract
 * keeps inventories and journals in SQLite rather than parsing every doc whole.
 */
// THE MAXIMUMS FOLLOW FROM THE ATTRIBUTES, so a saved base that does not was written by
// something other than the character: before 1.7.14 the client sent its BOOT TEMPLATE's bars
// in the seconds before the rejoin record landed (identity.lua, dynamic was not behind
// baselineReady), and prod "Control", an Orc with Str 55 / End 60, came back 35/35 health
// and 30/50 magicka. Repaired from what the engine itself derives:
//   fatigue = Str + Wil + Agi + End (creaturestats.cpp setAttribute)
//   health  = floor((Str + End) / 2) at level 1 (npcstats.cpp updateHealth; levels add to it)
//   magicka = Int x (1 + race/birthsign Fortify Maximum Magicka), in 0.5 steps up to 5x
// OT3-848: a LEVEL-1 health maximum above floor((Str + End) / 2) is reset too, and that is right:
// nothing a real level-1 character does raises its BASE health. Fortify Health and abilities are
// modifiers (Lua `base` leaves them out), base attributes move only at a level-up (which makes it
// level 2 and this rule stops), and the retail scripts that write the player's base health are
// testPlayerStats (a debug object), ouch_wraithguard (a drop, end of the main quest) and
// Tribunal's sethealth 0. Only a harness hook (sethpbase:) raises it, and the resume that re-reads
// the doc then gives the derived maximum back (s713: B's 515 came back 30). Returned and logged
// (players.bases_repaired) so a run's server log says when it happened.
/** OT3-2285 (sp-with-friends 1126): THE BAR WITHOUT ITS EFFECT. A Fortify or a Drain of Health, Magicka
 *  or Fatigue moves the bar's current for as long as it runs (spelleffects.cpp), and a body that is
 *  handed the bar puts the effect on again itself: with the points left in they counted twice at each
 *  login, 90 of 100 coming back as 140 under Fortify Health 50, and 30 of 60 as 0 under Drain Health
 *  30. Taken off as the effect's own end does: never above the maximum. A living character stays
 *  alive, where the end of the effect would have been the death. */
export function settledBar(k: 'hp' | 'mp' | 'ft', d: DynamicStatDoc): DynamicStatDoc {
  if (!d.e) return d;
  const floor = k === 'hp' ? 1 : 0;
  return { c: k === 'hp' && d.c <= 0 ? d.c : Math.max(floor, Math.min(d.b, d.c - d.e)), b: d.b };
}
export function settledBars<T extends NonNullable<PlayerDoc['stats']> | undefined>(stats: T): T {
  const d = stats?.dynamic;
  if (!stats || !d || !(d.hp?.e || d.mp?.e || d.ft?.e)) return stats;
  return { ...stats, dynamic: { hp: d.hp && settledBar('hp', d.hp), mp: d.mp && settledBar('mp', d.mp), ft: d.ft && settledBar('ft', d.ft) } };
}
export type BaseRepair = { stat: 'hp' | 'mp' | 'ft'; from: number; to: number };
/** Bloodmoon's GMST fWereWolfHealth (playerstate.ts WEREWOLF_HEALTH is the same number). */
export const WEREWOLF_HEALTH_MULT = 2;
const MAGICKA_BONUS: Record<string, number> = { breton: 0.5, 'high elf': 1.5, fay: 0.5, elfborn: 1.5, wombburned: 2 };
export function repairBases(doc: PlayerDoc): BaseRepair[] {
  const out: BaseRepair[] = [];
  const dyn = doc.stats?.dynamic, a = doc.stats?.attributes;
  if (!dyn || !a) return out;
  // OT3-2191 (sp-with-friends 1121): MAGICKA AND FATIGUE KEEP THEIR SHARE OF THE MAXIMUM, as in the
  // engine whenever an attribute moves (creaturestats.cpp setAttribute, recalculateMagicka). The saved
  // maximum has a running drain or a worn Fortify in it, this one has not, and the login puts the
  // effect back on, which scales the current by the ratio: with the old current left standing, a full
  // bar under Drain Intelligence was half empty after each login, and a spent bar under a Fortify
  // Intelligence ring grew. Health is not scaled: no attribute moves its maximum after creation.
  const set = (stat: BaseRepair['stat'], d: { c: number; b: number }, to: number) => {
    if (d.b === to) return;
    out.push({ stat, from: d.b, to });
    if (stat !== 'hp' && d.b > 0) d.c = to * Math.min(1, d.c / d.b);
    d.b = to;
  };
  const at = (id: string) => typeof a[id] === 'number' ? Math.max(0, a[id] - (a[`${id}_damage`] ?? 0)) : undefined;
  const str = at('strength'), end = at('endurance'), wil = at('willpower'), agi = at('agility');
  if (dyn.ft && str !== undefined && end !== undefined && wil !== undefined && agi !== undefined) set('ft', dyn.ft, str + wil + agi + end);
  // ponytail: health is only exact at level 1; past it the gains depend on Endurance at each level-up.
  const sb = a.strength, eb = a.endurance;
  // OT3-899: hp.b is the maximum of the FORM the character was saved in, and a werewolf's is the
  // man's x fWereWolfHealth (actorutil.cpp applyWerewolfStats; playerstate.ts takes the exact
  // doubling, the avatar stands on it). Resetting a wolf's to the man's made the restore's
  // un-transform (identity.lua, shared.wolfRestoreBase) halve a man's maximum.
  const form = doc.appearance?.isWerewolf === true ? WEREWOLF_HEALTH_MULT : 1;
  if (dyn.hp && doc.stats?.level === 1 && typeof sb === 'number' && typeof eb === 'number') set('hp', dyn.hp, Math.floor((sb + eb) / 2) * form);
  const int = at('intelligence');
  if (dyn.mp && int !== undefined && int > 0) {
    const m = dyn.mp.b / int;
    const onStep = m >= 1 - 1 / int && m <= 5 + 1 / int && Math.abs(m * 2 - Math.round(m * 2)) * int <= 2;
    if (!onStep) {
      const bonus = (MAGICKA_BONUS[doc.appearance?.race?.toLowerCase() ?? ''] ?? 0) + (MAGICKA_BONUS[doc.appearance?.birthsign?.toLowerCase() ?? ''] ?? 0);
      set('mp', dyn.mp, Math.floor(int * (1 + bonus)));
    }
  }
  return out;
}

export function readCharacterCards(dataDir: string, keys: string[]):
  Map<string, { name?: string; level?: number; cell?: string }> {
  const out = new Map<string, { name?: string; level?: number; cell?: string }>();
  const path = join(dataDir, 'players.db');
  if (keys.length === 0 || !existsSync(path)) return out;
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const q = db.prepare(`SELECT json_extract(doc, '$.appearance.name') AS name,
      json_extract(doc, '$.stats.level') AS level, json_extract(doc, '$.positions') AS positions,
      json_extract(doc, '$.position.cellKey') AS cell FROM players WHERE key = ?`);
    for (const key of keys) {
      const r = q.get(key) as { name: string | null; level: number | null; positions: string | null;
        cell: string | null } | undefined;
      if (!r) continue;
      const latest = r.positions ? mostRecentPosition(JSON.parse(r.positions)) : undefined;
      out.set(key, { name: r.name ?? undefined, level: r.level ?? undefined, cell: latest?.cellKey ?? r.cell ?? undefined });
    }
  } catch (err) {
    log('warn', 'playerstore.cards_failed', { error: String(err) });
  } finally {
    db.close();
  }
  return out;
}

export class PlayerStore {
  // Phase H: accounts that own no character. A sim peer connects as a client but has no
  // inventory, stats or progress to keep — persisting a doc for it writes junk into
  // players/ and, worse, would restore stale state onto a freshly spawned peer. Registered
  // at join and cleared at leave.
  private ephemeral = new Set<string>();

  markEphemeral(key: string): void {
    this.ephemeral.add(key);
    this.forget(key);
  }

  private forget(key: string): void {
    this.cache.delete(key);
    this.dirty.delete(key);
    this.pressing.delete(key);
    this.soonKeys.delete(key);
    this.factRows.delete(key);
    this.factMarks.delete(key);
    this.factsObj.delete(key);
  }

  /** Finding 1030: this character's facts that name a running fight or walk (`forked`, or `moved` with an id), as [cell, ref].
   *  Every pass of the server asks it for everybody online: only the first walks through all their cells. */
  namedFactsOf(key: string): [string, string][] {
    const facts = this.cache.get(key)?.facts;
    if (!facts) return [];
    let at = this.namedFacts.get(facts);
    if (!at) this.namedFacts.set(facts, (at = { cells: new Set(), touched: new Set(Object.keys(facts)) }));
    for (const c of at.touched) if (Object.values(facts[c] ?? {}).some(namesARun)) at.cells.add(c); else at.cells.delete(c);
    at.touched.clear();
    const out: [string, string][] = [];
    for (const c of at.cells) for (const [ref, f] of Object.entries(facts[c] ?? {})) if (namesARun(f)) out.push([c, ref]);
    return out;
  }

  /** OT3-278: a writer changed doc.facts[cell] (phase/facts.ts setFact/clearFact), so that row is
   *  rewritten at the next flush without comparing every cell. Unmarked changes are still
   *  caught: by identity when doc.facts is replaced, and by the full compare each snapshot. */
  touchFacts(key: string, cell: string): void {
    const facts = this.cache.get(key)?.facts;
    if (facts) this.namedFacts.get(facts)?.touched.add(cell);
    const m = this.factMarks.get(key);
    if (m === 'all') return;
    if (m) m.add(cell); else this.factMarks.set(key, new Set([cell]));
  }


  // Withhold the DISK WRITE while a character is still in Morrowind's opening sequence. The
  // in-memory doc is built normally — quests, stats and position all work for the session —
  // only nothing reaches players/ until creation finishes. Suppressing the doc itself instead
  // (markEphemeral) also stops it forming, which breaks state sync for the very characters
  // this is meant to protect.
  //
  // Why withhold at all: a doc captured partway through a scripted sequence restores a
  // half-built character into a script that has already moved past the step that built it, so
  // what comes back is not what was saved. Cleared by allowSaves() on ChargenComplete.
  private creating = new Set<string>();

  suppressSaves(key: string): void {
    this.creating.add(key);
    // A new character under this key: whatever was erased before is not this one.
    try { this.db.prepare('DELETE FROM erased WHERE key = ?').run(key); } catch { /* best effort */ }
  }
  allowSaves(key: string): void { this.creating.delete(key); }

  /** OT3-1063 finding 552: CREATION STARTED AGAIN. A page reloaded in the opening boots a new game
   *  under the same provisional id, so what the first run left under that id (a doc still in memory,
   *  or the row the sweep wrote once that session had closed) is not this character's: its facts,
   *  topics and globals would be filed on the finished one. Never a character with a slot (the
   *  caller's check); a doc that stands outside the opening's cells is somebody who played on
   *  without a slot (the slots were full), and is kept. Returns whether the run starts clean. */
  startOver(key: string, inOpening: (cellKey: string | undefined) => boolean): boolean {
    const old = this.cache.get(key) ?? this.loadSync(key);
    if (!old) return true;
    if (old.position && !inOpening(old.position.cellKey)) return false;
    this.forget(key);
    clearTimeout(this.debounce.get(key));
    this.debounce.delete(key);
    try {
      for (const t of ['players', 'player_facts', 'player_rev']) this.db.prepare(`DELETE FROM ${t} WHERE key = ?`).run(key);
    } catch (err) { log('warn', 'players.start_over_failed', { player: key, error: String(err) }); }
    return true;
  }

  private cache = new Map<string, PlayerDoc>(); // key = account nameLower
  private dirty = new Set<string>();
  private debounce = new Map<string, NodeJS.Timeout>();
  private sweepTimer: NodeJS.Timeout;
  // Supplies the freshest position for online players at flush time.
  private livePosition: (key: string) => LivePosition | undefined = () => undefined;
  // Finding 557: the gains a live session holds that its record does not count yet.
  private liveGains: (key: string) => ReadonlyMap<string, number> | undefined = () => undefined;
  private liveCoins: (key: string) => number = () => 0; // OT3-2586
  private liveOwed: (key: string) => PlayerDoc['owed'] = () => undefined;
  private liveRaises: (key: string) => PlayerDoc['raises'] = () => undefined;

  private readonly worldId: string;
  private readonly db: DatabaseSync;
  // OT3-265: the world's content list (CellStore.contentList), the key space docs are kept in.
  private content?: string[];

  // OT3-278: per character, the fact rows as last written (cell -> JSON). undefined = not known
  // (loaded from an inline-facts doc, or a write failed): the next write replaces them all.
  private factRows = new Map<string, Map<string, string>>();
  // Cells a writer said it changed (touchFacts); 'all' = compare every cell at the next write.
  private factMarks = new Map<string, Set<string> | 'all'>();
  // The doc.facts object last written: a writer replacing it wholesale is caught by identity.
  private factsObj = new Map<string, object | undefined>();
  // Finding 1030: per doc.facts object, the cells with a fact that names a fight or a walk, and the cells touched since.
  private namedFacts = new WeakMap<object, { cells: Set<string>; touched: Set<string> }>();
  private soonKeys = new Set<string>();
  private soonTimer?: NodeJS.Timeout;
  private soonMs = DEFAULT_SOON_MS;
  private batching = 0;
  private batchKeys = new Set<string>();
  private lastRev = 0;
  private bigDocLogAt = 0;

  private goldCache?: { at: number; v: number[] };
  /** OT3-379: each character doc's gold (inventory stacks of gold_001), read off disk, cached 60 s
   *  so a scrape never costs a table scan twice a minute. Unflushed changes show up after a flush. */
  goldBalances(now = Date.now()): number[] {
    if (this.goldCache && now - this.goldCache.at < 60_000) return this.goldCache.v;
    let v: number[] = [];
    try {
      v = (this.db.prepare(`SELECT sum(json_extract(j.value, '$.n')) AS g FROM players p, json_each(p.doc, '$.inventory') j
        WHERE json_extract(j.value, '$.id') = 'gold_001' GROUP BY p.key`).all() as { g: number }[]).map((r) => Number(r.g));
    } catch { /* best effort: a metrics read must never throw */ }
    this.goldCache = { at: now, v };
    return v;
  }

  private activeCache = new Map<string, { at: number; seen: number | undefined }>();
  /** OT3-399: when this character's doc was last written by a live session (the stamp every flush puts
   *  on `positions[world].at`), ms since the epoch; undefined = unknown (no doc, or no stamp). Cached
   *  10 minutes: a cell load asks about every character with a copy in it. */
  lastActiveAt(key: string, now = Date.now()): number | undefined {
    const hit = this.activeCache.get(key);
    if (hit && now - hit.at < 600_000) return hit.seen;
    let seen: number | undefined;
    const cached = this.cache.get(key);
    try {
      const positions = cached ? cached.positions : (() => {
        const row = this.db.prepare("SELECT json_extract(doc, '$.positions') AS p FROM players WHERE key = ?").get(key) as { p: string | null } | undefined;
        return row?.p ? JSON.parse(row.p) as PlayerDoc['positions'] : undefined;
      })();
      for (const v of Object.values(positions ?? {})) {
        const t = typeof v?.at === 'string' ? Date.parse(v.at) : NaN;
        if (Number.isFinite(t) && (seen === undefined || t > seen)) seen = t;
      }
    } catch { /* unknown stays unknown */ }
    this.activeCache.set(key, { at: now, seen });
    return seen;
  }
  /** Finding 1564: who was playing when this world last wrote anything: the characters whose place was stamped within `span` before the
   *  newest stamp of all, if that one is no older than `maxAge`. A server that crashed or was killed leaves no other list of them. */
  lastHere(span: number, maxAge: number, now = Date.now()): { charId: string; cellKey: string; at: number; left?: true }[] {
    try {
      const rows = (this.db.prepare(`SELECT p.key AS charId, json_extract(j.value, '$.cellKey') AS cellKey, json_extract(j.value, '$.at') AS at, json_extract(p.doc, '$.exited') AS gone
        FROM players p, json_each(p.doc, '$.positions') j WHERE json_extract(j.value, '$.at') >= ?`).all(new Date(now - maxAge - span).toISOString()) as { charId: string; cellKey: unknown; at: unknown; gone: unknown }[])
        .flatMap((r) => (typeof r.cellKey === 'string' && typeof r.at === 'string' && Date.parse(r.at) <= now + 60_000 ? [{ charId: r.charId, cellKey: r.cellKey, at: Date.parse(r.at), ...(r.gone ? { left: true as const } : {}) }] : []));
      const last = Math.max(...rows.map((r) => r.at));
      return now - last <= maxAge ? rows.filter((r) => r.at >= last - span).sort((a, b) => a.at - b.at) : []; // of two characters of one account the last one played wins
    } catch (err) {
      log('warn', 'players.last_here_failed', { error: String(err) });
      return [];
    }
  }

  /** OT3-399: away for more than `days` days (false when unknown or when days <= 0). */
  idleSince(key: string, days: number, now = Date.now()): boolean {
    if (!(days > 0)) return false;
    const seen = this.lastActiveAt(key, now);
    return seen !== undefined && now - seen > days * 86_400_000;
  }

  // OT3-503 slice 2: with [gateway.layers] on, a character write lands only while this world's
  // layer holds the account's lease (core/layerguard.ts). Absent (the default), every write
  // lands as before.
  private writeFence?: (key: string) => boolean;
  setWriteFence(fn: ((key: string) => boolean) | undefined): void { this.writeFence = fn; }

  /** [persist] progressFlushMs (0 = default-mode writes wait for the sweep, as before OT3-278). */
  setProgressFlushMs(ms: number): void { this.soonMs = Math.max(0, ms); }

  // dataDir: where docs live — under the F3 gateway this is the SHARED dir, so a character
  // doc follows the player across worlds. worldId scopes positions.
  constructor(dataDir: string, worldId = 'default') {
    this.db = openDb(join(dataDir, 'players.db'), PLAYER_MIGRATIONS);
    this.worldId = worldId;
    this.pruneExpired();
    this.pruneSnapshots(-1); // at boot nobody waits: all of them
    this.sweepTimer = guardedInterval('players', beat({ playersFlush: () => this.flushAll(),
      playersPrune: () => { if (Date.now() - this.prunedAt >= PRUNE_EVERY_MS) this.pruneExpired(); else this.pruneSnapshots(); } }), SWEEP_MS);
    this.sweepTimer.unref();
  }

  /** Rows past their time, at boot and then once an hour. Finding 670: this ran at boot only, and
   *  a world stays up for weeks, so every snapshot since the last deploy stayed. A snapshot older
   *  than SNAPSHOT_TTL_MS was already gone after any restart: no restore could count on it. */
  private prunedAt = 0;
  private pruneExpired(): void {
    this.prunedAt = Date.now();
    // Backlog 196: a tombstone only has to outlive any sweep that could still rewrite the
    // row (seconds); 90 days is generous, and without this the table grows forever.
    try { this.db.prepare('DELETE FROM erased WHERE at < ?').run(this.prunedAt - ERASED_TTL_MS); } catch { /* best effort */ }
    this.pruneSnapshots();
  }
  /** Finding 1812: a slice at each sweep. In one go it read the whole table (91 ms with a day of 256 people) and then
   *  freed an hour's rows, all on the event loop; 100 rows are 4 ms, and 45 s of 256 people make 20. */
  private pruneSnapshots(max = 100): void {
    try {
      this.db.prepare('DELETE FROM snapshots WHERE rowid IN (SELECT rowid FROM snapshots WHERE ts < ? ORDER BY ts LIMIT ?)').run(Date.now() - SNAPSHOT_TTL_MS, max);
    } catch { /* best effort */ }
  }

  /** OT3-265: the world's content list is `names` (WorldState.adoptContentList, BEFORE the cell
   *  docs follow, and at boot with the list the world was stamped with). Every character's
   *  content-ref keys follow it by file name, online and offline, snapshots included.
   *
   *  `assumed` is the list an UNSTAMPED doc was written under (the world's previous list);
   *  undefined = unstamped docs are already in `names`. A doc carries its own stamp and is
   *  rewritten with it in one row write, inside ONE transaction for every row: a crash leaves
   *  either nothing or everything remapped, and a rerun skips what is already in `names`.
   *  Returns the characters whose keys moved (their derived phase state is stale). */
  adoptContentList(names: readonly string[], assumed?: readonly string[]): { chars: string[]; changed: number; dropped: number } {
    const chars = new Set<string>();
    let changed = 0, dropped = 0;
    const note = (key: string | undefined, r: { changed: number; dropped: number }): void => {
      changed += r.changed; dropped += r.dropped;
      if (key !== undefined && (r.changed || r.dropped)) chars.add(key);
    };
    // Rows already stamped with exactly `names` are skipped in SQL: this runs at every boot.
    const stamp = JSON.stringify(names);
    const stale = "WHERE json_extract(doc, '$.keyspace') IS NOT ?";
    tx(this.db, () => {
      for (const row of this.db.prepare(`SELECT key, doc FROM players ${stale}`).all(stamp) as { key: string; doc: string }[]) {
        const disk = readFullDoc(this.db, row.key, row.doc); // OT3-278: its fact rows remap too
        const r = moveDocTo(disk, names, assumed);
        if (r.touched) { writeFullDoc(this.db, row.key, disk); splitFactsSql(this.db, row.key); }
        if (!this.cache.has(row.key)) note(row.key, r); // a cached one is counted below
      }
      const snapUpd = this.db.prepare('UPDATE snapshots SET doc = ? WHERE key = ? AND ts = ?');
      for (const row of this.db.prepare(`SELECT key, ts, doc FROM snapshots ${stale}`).all(stamp) as { key: string; ts: number; doc: string }[]) {
        const doc = JSON.parse(row.doc) as PlayerDoc;
        if (moveDocTo(doc, names, assumed).touched) snapUpd.run(JSON.stringify(doc), row.key, row.ts);
      }
    });
    // The cached copies are canonical (written whole at their next flush, online characters
    // among them) and sit in the key space their row was read in: they follow too.
    for (const [key, doc] of this.cache) {
      const r = moveDocTo(doc, names, assumed);
      if (r.touched) { this.dirty.add(key); this.factMarks.set(key, 'all'); if (doc.facts) this.namedFacts.delete(doc.facts); }
      note(key, r);
    }
    if (!sameContentList(this.content, names) && (changed || dropped)) {
      log('warn', 'players.content_remapped', { changed, dropped, chars: chars.size, to: names.join(',') });
    }
    this.content = [...names];
    return { chars: [...chars], changed, dropped };
  }

  /** OT3-265: says LOUDLY at boot when characters hold facts provably written in the scanner's
   *  key space (provablyMiskeyedFacts). They survive only until the content list next changes:
   *  a remap then moves the scanner's Tribunal/mod keys by the wrong file name, past repair. */
  warnMiskeyedFacts(names: readonly string[]): { chars: number; facts: number; pastList: { chars: number; facts: number } } {
    let chars = 0, facts = 0;
    // OT3-305: keys past the end of the list are counted apart. The repair tool cannot place them
    // (`unresolved`), so folded into this warning they kept it firing after a successful repair.
    const pastList = { chars: 0, facts: 0 };
    try {
      const byKey = new Map<string, NonNullable<PlayerDoc['facts']>>();
      for (const r of this.db.prepare('SELECT key, cell, facts FROM player_facts').all() as { key: string; cell: string; facts: string }[]) {
        let f = byKey.get(r.key); if (!f) byKey.set(r.key, f = {});
        f[r.cell] = JSON.parse(r.facts) as Record<string, Fact>;
      }
      // An inline copy (an older build, a tool) is the doc's truth over its rows (loadFacts).
      for (const r of this.db.prepare("SELECT key, json_extract(doc, '$.facts') AS f FROM players WHERE json_type(doc, '$.facts') = 'object'").all() as { key: string; f: string }[]) {
        byKey.set(r.key, JSON.parse(r.f) as NonNullable<PlayerDoc['facts']>);
      }
      for (const [key, f] of byKey) {
        const row = { key };
        const cached = this.cache.get(key);
        const doc = cached ?? { facts: f };
        const past = pastListFacts(doc, names);
        const n = provablyMiskeyedFacts(doc, names) - past;
        if (n) { chars++; facts += n; }
        if (past) { pastList.chars++; pastList.facts += past; }
      }
    } catch (err) {
      log('warn', 'players.miskeyed_facts_check_failed', { error: String(err) });
      return { chars, facts, pastList };
    }
    if (facts) {
      log('warn', 'players.facts_in_scanner_keyspace', {
        chars, facts,
        note: 'facts keyed c:<ref>:0 (builtin.omwscripts) were written in the phase scanner key space and never apply. '
          + 'Stop the server and run tools/repair-fact-keys.ts (dry run, then --apply --backup-dir) BEFORE any '
          + 'content-list / load-order change and before tools/migrate-quest-facts.ts (server/README.md, OT3-265 runbook).',
      });
    }
    if (pastList.facts) {
      log('warn', 'players.facts_past_content_list', {
        ...pastList,
        note: 'facts keyed to a content file index past the end of the world\'s list (a plugin removed while an older build ran) '
          + 'name no ref and never apply. repair-fact-keys reports them `unresolved` and cannot place them; '
          + 'leave them or clear them by hand (/facts clear). Not a reason to hold back a load-order change.',
      });
    }
    return { chars, facts, pastList };
  }

  setLivePositionProvider(fn: (key: string) => LivePosition | undefined): void {
    this.livePosition = fn;
  }
  setLiveGainsProvider(fn: (key: string) => ReadonlyMap<string, number> | undefined): void {
    this.liveGains = fn;
  }
  /** OT3-2586: the coins a trade has moved and no pack has shown (fewer than none: something was bought). */
  setLiveCoinsProvider(fn: (key: string) => number): void {
    this.liveCoins = fn;
  }
  setLiveOwedProvider(fn: (key: string) => PlayerDoc['owed']): void {
    this.liveOwed = fn;
  }
  setLiveRaisesProvider(fn: (key: string) => PlayerDoc['raises']): void {
    this.liveRaises = fn;
  }



  // Character deletion: drop the cached copy FIRST so a pending sweep cannot rewrite the row
  // we are about to delete, then remove it. A missing row is already gone, not an error.
  async erase(key: string): Promise<void> {
    this.forget(key);
    await Promise.resolve();
    try {
      this.db.prepare('DELETE FROM players WHERE key = ?').run(key);
      this.db.prepare('DELETE FROM player_facts WHERE key = ?').run(key); // OT3-278
      this.db.prepare('DELETE FROM player_rev WHERE key = ?').run(key);
      this.db.prepare('DELETE FROM snapshots WHERE key = ?').run(key); // OT3-184: erasure means the history too
      eraseCharMail(this.db, key); // OT3-650
      eraseMapTiles(this.db, key); // finding 723
      this.db.prepare('INSERT OR REPLACE INTO erased (key, at) VALUES (?, ?)').run(key, Date.now());
    } catch (err) {
      log('warn', 'playerstore.erase_failed', { key, error: String(err) });
    }
  }

  // undefined = no snapshot yet (fresh chargen). Loaded docs are cached as canonical.
  async get(key: string): Promise<PlayerDoc | undefined> {
    const cached = this.cache.get(key);
    if (cached) return cached;
    return this.loadSync(key);
  }

  /** Read a doc straight off disk and cache it. node:sqlite is synchronous, so this is a
   *  plain function call — which is what lets update() use it too.
   *
   *  update() used to FABRICATE an empty doc on a cache miss. Every miss therefore became a
   *  silent truncation: the stub gets one field written into it and flushKey stores it with
   *  INSERT OR REPLACE, so inventory, stats, journal and appearance are dropped from the row.
   *  A cache miss is normal (a supersede tearing down the previous session, an eviction, a
   *  path that writes before anyone read) and must never mean "this character is new". */
  private loadSync(key: string): PlayerDoc | undefined {
    const row = this.db.prepare('SELECT doc FROM players WHERE key = ?').get(key) as
      { doc: string } | undefined;
    if (!row) return undefined;
    const loaded = JSON.parse(row.doc) as PlayerDoc;
    this.loadFacts(key, loaded);
    // JSON turned equipment slot keys into strings; normalize back to numbers.
    if (loaded.equipment) {
      const eq: Record<number, string> = {};
      for (const [k, v] of Object.entries(loaded.equipment)) eq[Number(k)] = v;
      loaded.equipment = eq;
    }
    // A bar above its max is a 1.7.13 leftover (a base-only restore left current where it
    // was: prod "Control" saved magicka 50/30); cap it here, the one door every reader comes
    // through. What a running Fortify explains of it comes off first (finding 1126).
    if (loaded.stats) loaded.stats = settledBars(loaded.stats);
    const dyn = loaded.stats?.dynamic;
    if (dyn) {
      const fixed = repairBases(loaded);
      if (fixed.length) log('info', 'players.bases_repaired', { player: key, level: loaded.stats?.level, repairs: fixed });
    }
    if (dyn) for (const d of [dyn.hp, dyn.mp, dyn.ft]) if (d && d.c > d.b) d.c = d.b;
    this.materializePosition(loaded);
    // Finding 557: written by a process that died before the next declaration counted them.
    if (loaded.gains) {
      const inv = (loaded.inventory ??= []);
      for (const g of loaded.gains) {
        const have = inv.find((i) => i.id === g.id);
        if (have) have.n += g.n; else inv.push({ id: g.id, n: g.n });
        // The page that comes back says "gained" for them once more if nobody had heard it.
        if (g.srv) loaded.invSrv = [...new Set([...(loaded.invSrv ?? []), g.id.toLowerCase()])];
      }
      loaded.inventory = inv.filter((i) => i.n > 0); // OT3-2586: the price of something bought is a gain of less than nothing
      log('info', 'players.gains_folded', { player: key, items: loaded.gains });
      delete loaded.gains;
      this.dirty.add(key);
    }
    // Finding 1161: the same for what the server itself gave; listed until the client declares (a page that
    // outlived the process may report the item once more, or never got it).
    if (loaded.owed) {
      const inv = (loaded.inventory ??= []);
      for (const g of loaded.owed) {
        const have = inv.find((i) => i.id.toLowerCase() === g.id.toLowerCase());
        if (have) have.n += g.n; else inv.push({ id: g.id, n: g.n });
        for (const t of loaded.openTakes ?? []) if (takeKey(t.id) === takeKey(g.id)) t.b += g.n - (g.behind ?? 0); // not the picked-up one (finding 915)
      }
      loaded.gives = [...(loaded.gives ?? []), ...loaded.owed.map(({ behind: _b, ...g }) => g)]; // finding 1381
      log('info', 'players.owed_folded', { player: key, items: loaded.owed });
      delete loaded.owed;
      this.dirty.add(key);
    }
    // Finding 1500: a dropped pile picked up, the answer never heard, the pack told since without it, and then this process was
    // killed (a session's end would have put it back: opentakes.ts closeTakes).
    let cameBack = false;
    for (const t of loaded.openTakes ?? []) if (!t.c) {
      const inv = (loaded.inventory ??= []), lc = t.id.toLowerCase();
      const missing = Math.min(t.n, t.b + t.n - inv.reduce((n, i) => n + (takeKey(i.id) === takeKey(t.id) ? i.n : 0), 0));
      if (missing <= 0) continue;
      const have = inv.find((i) => i.id.toLowerCase() === lc);
      layState(loaded, t.id, t.st, have?.n ?? 0, missing);
      if (have) have.n += missing; else inv.push({ id: t.id, n: missing });
      loaded.invSrv = [...new Set([...(loaded.invSrv ?? []), lc])];
      cameBack = true;
      log('info', 'players.open_pickup_folded', { player: key, item: t.id, n: missing });
      this.dirty.add(key);
    }
    if (loaded.openTakes?.some((t) => !t.c)) {
      loaded.openTakes = loaded.openTakes.filter((t) => t.c);
      if (cameBack) { // no sign of an equal thing with a place
        const rows = loaded.openTakes.map((t) => ({ id: t.id, n: t.n, base: t.b }));
        behindTheRecord(rows, loaded.inventory ?? []);
        loaded.openTakes.forEach((t, i) => { t.b = rows[i]!.base; });
      }
      this.dirty.add(key);
    }
    // OT3-265: a row written under another list (an older snapshot restored, another process
    // that had not adopted yet) is brought into this world's key space before anyone reads it.
    if (this.content && loaded.keyspace && moveDocTo(loaded, this.content, undefined).touched) this.dirty.add(key);
    this.cache.set(key, loaded);
    return loaded;
  }

  /** OT3-278: folds the character's fact rows into `doc`. A doc whose JSON still has `facts`
   *  (written by an older build, a tool, a snapshot restore) is the truth: its rows are then
   *  unknown and the next write replaces them all with what the doc holds. */
  private loadFacts(key: string, doc: PlayerDoc): void {
    if ('facts' in doc) {
      if (doc.facts && Object.keys(doc.facts).length === 0) delete doc.facts;
      this.factRows.delete(key);
      this.dirty.add(key); // split it at the next flush
    } else {
      const rows = new Map<string, string>();
      const facts: NonNullable<PlayerDoc['facts']> = {};
      for (const r of this.db.prepare('SELECT cell, facts FROM player_facts WHERE key = ?').all(key) as { cell: string; facts: string }[]) {
        rows.set(r.cell, r.facts);
        facts[r.cell] = JSON.parse(r.facts) as Record<string, Fact>;
      }
      if (rows.size) doc.facts = facts;
      this.factRows.set(key, rows);
    }
    this.factMarks.delete(key);
    this.factsObj.set(key, doc.facts);
  }

  // One world (OT3-41): the position is where the character last stood, whatever world key
  // wrote it. No entry at all leaves the default spawn.
  private materializePosition(doc: PlayerDoc): void {
    if (!doc.positions) return;
    const last = doc.positions[this.worldId] ?? mostRecentPosition(doc.positions);
    // The `at` stamp is the map's, not the pose's: it must not ride into the Welcome.
    if (last) doc.position = { cellKey: last.cellKey, x: last.x, y: last.y, z: last.z };
    else delete doc.position;
  }

  /** This character has left THIS world. Flush first, then forget it.
   *
   *  get() answers from the cache and never re-reads disk, and flushKey writes the WHOLE doc
   *  with INSERT OR REPLACE. A long-lived world (the shared one never restarts) therefore held
   *  a snapshot from the player's last visit for as long as it stayed up: play at home for an
   *  hour, come back, and its next flush replaced that hour with the stale copy. Silent, and
   *  it destroyed real progress.
   *
   *  Forgetting is safe precisely because the doc was just written: the next join re-reads it
   *  from disk, which is the only copy that can be current when several world processes share
   *  one players.db. */
  async releaseCached(key: string, by?: object): Promise<void> {
    // OT3-1063 finding 550: a session that took the character over keeps its copy (claim, below).
    if (this.heldByOther(key, by)) return;
    if (this.dirty.has(key)) await this.flushKey(key);
    if (this.heldByOther(key, by)) return; // taken over while that write ran
    this.holders.delete(key);
    // NOT `dirty.delete(key)`: an update() that landed DURING the await above set the flag
    // again, and clearing it here would discard that write entirely (the doc is evicted from
    // cache on the next line, so there is no second chance). flushKey already clears the flag
    // for what it actually wrote; anything still marked dirty is newer than the flush and
    // must survive to the sweep.
    if (!this.dirty.has(key)) this.forget(key);
    this.creating.delete(key);
    // The sim-peer flag is per-connection state too. clearEphemeral existed for this and was
    // never called anywhere, so a key stayed ephemeral for the life of the process.
    this.ephemeral.delete(key);
  }

  /** OT3-1063 finding 550: WHICH SESSION PLAYS EACH CHARACTER HERE. A login over a session that is
   *  still open (a second computer, another browser) loads the doc and only then tears the old
   *  session down; the old one's release dropped the shared copy from under the new one, whose
   *  whole join was then sent from an empty record (no journal, topics, globals, kills, facts,
   *  bounty). The session that claims last holds the character: only its own release forgets it,
   *  and a release by nobody in particular (a tool, a lingering body) never does. Called BEFORE
   *  the old session is closed. */
  claim(key: string, by: object): void {
    this.holders.set(key, by);
    if (!this.cache.has(key)) this.loadSync(key);
  }
  private readonly holders = new Map<string, object>();
  private heldByOther(key: string, by?: object): boolean {
    const h = this.holders.get(key);
    return h !== undefined && h !== by;
  }

  // Synchronous view for fan-out paths (docs of connected players are always cached,
  // because login always calls get()).
  getCached(key: string): PlayerDoc | undefined {
    return this.cache.get(key);
  }

  // Mutate the canonical doc (created on first touch) and mark it dirty.
  // flush: 'now' writes immediately (at the end of the enclosing batch()), 'soon' (the default,
  // OT3-278) within progressFlushMs together with every other doc touched meanwhile,
  // 'debounced' waits EQUIP_DEBOUNCE_MS collapsing bursts, 'sweep' leaves it to the 45 s sweep
  // / next explicit flush (chatty state: bars, the peer's reports).
  update(key: string, fn: (doc: PlayerDoc) => void, flush: 'now' | 'soon' | 'debounced' | 'sweep' = 'soon'): void {
    if (this.ephemeral.has(key)) return; // a sim peer has no character to save
    // Cache, then DISK, and only then a genuinely new character. Fabricating on a miss is
    // what made a miss destructive — see loadSync.
    let doc = this.cache.get(key) ?? this.loadSync(key);
    if (!doc) {
      doc = {};
      this.cache.set(key, doc);
    }
    fn(doc);
    this.dirty.add(key);
    if (flush === 'soon' || flush === 'now') this.pressing.add(key);
    if (flush === 'soon' && this.soonMs === 0) flush = 'sweep';
    if (flush === 'now' && this.batching > 0) {
      this.batchKeys.add(key);
    } else if (flush === 'now') {
      void this.flushKey(key);
    } else if (flush === 'soon') {
      this.soonKeys.add(key);
      if (!this.soonTimer) {
        this.soonTimer = guardedTimeout('players_soon', () => {
          this.soonTimer = undefined;
          const keys = [...this.soonKeys];
          this.soonKeys.clear();
          return timeFlush('players', () => this.commitSliced(keys));
        }, this.soonMs);
        this.soonTimer.unref();
      }
    } else if (flush === 'debounced' && !this.debounce.has(key)) {
      const timer = guardedTimeout('players_debounce', () => {
        this.debounce.delete(key);
        return this.flushKey(key);
      }, EQUIP_DEBOUNCE_MS);
      timer.unref();
      this.debounce.set(key, timer);
    }
  }

  /** OT3-278 outbox: changes to this doc are still waiting for their write. A character in
   *  creation is never written (suppressSaves), so nothing is waiting for it. */
  unsaved(key: string): boolean {
    return this.dirty.has(key) && !this.creating.has(key) && !this.ephemeral.has(key);
  }

  /** Finding 1508: characters with a change of 'soon' or 'now' that is not written yet. */
  private readonly pressing = new Set<string>();
  /** Finding 1508: unsaved, and more than what may wait ('debounced', 'sweep'): the Ack of an event waits for this. */
  pressed(key: string): boolean { return this.pressing.has(key) && this.unsaved(key); }

  /** OT3-278: every 'now' write inside fn lands in ONE transaction at its end: a value moving
   *  between two characters (a trade) is on disk for both or for neither. */
  batch<T>(fn: () => T): T {
    this.batching++;
    try {
      return fn();
    } finally {
      if (--this.batching === 0 && this.batchKeys.size) {
        const keys = [...this.batchKeys];
        this.batchKeys.clear();
        this.commitKeys(keys);
      }
    }
  }

  /** OT3-650: batch() whose ONE players.db transaction also runs `rows` (another table of
   *  players.db: the mail escrow). All or nothing: every doc fn wrote with 'now' and the rows
   *  land together, or none of them does and this throws -- the docs are dirty again and the
   *  caller must put back what fn changed in memory. A doc that cannot be written now (a
   *  character in creation, erased, held by another layer) fails the whole call, so rows never
   *  land without the doc they belong with. Not nestable inside batch(). */
  batchWith<T>(fn: () => T, rows: (db: DatabaseSync) => void): T {
    if (this.batching > 0) throw new Error('players.batchWith inside a batch');
    this.batching++;
    let out: T;
    try {
      out = fn();
    } catch (err) {
      this.batchKeys.clear(); // still dirty: the sweep writes whatever the caller puts back
      throw err;
    } finally {
      this.batching--;
    }
    const keys = [...this.batchKeys];
    this.batchKeys.clear();
    const staged = this.stageKeys(keys);
    if (staged.length !== keys.length) {
      this.unstage(staged);
      for (const k of keys) if (this.cache.has(k)) { this.dirty.add(k); this.pressing.add(k); }
      throw new Error('players.batch_with_unwritable');
    }
    try {
      const { rows: n } = tx(this.db, () => {
        const r = applyStagedRows(this.db, staged, this.now());
        rows(this.db);
        return r;
      });
      this.committed(staged);
      metrics.persistRows.inc({ store: 'players' }, n);
    } catch (err) {
      this.unstage(staged);
      for (const st of staged) this.failed.add(st.key);
      metrics.persistFlushFailed.inc({ store: 'players' }); // OT3-1714
      log('error', 'players.batch_with_failed', { players: keys, error: String(err) });
      throw err;
    }
    return out;
  }

  async flushKey(key: string): Promise<void> {
    await timeFlush('players', async () => { this.commitEach([key]); });
  }

  /** Writes `keys` (the dirty ones) in one transaction. Synchronous. */
  commitKeys(keys: readonly string[]): void {
    const staged = this.stageKeys(keys);
    if (staged.length) this.applyStaged(staged);
  }

  /** OT3-278: encodes the dirty docs among `keys` and clears their dirty flags, writing nothing.
   *  The caller must applyStaged() them, or unstage() them if it cannot. */
  stageKeys(keys: readonly string[]): StagedDoc[] {
    const out: StagedDoc[] = [];
    try {
      for (const key of keys) {
        const st = this.stage(key);
        if (st) out.push(st);
      }
    } catch (err) {
      // Finding 568: these rows go together or not at all. None goes: they are marked for the next flush again.
      this.unstage([...out, ...keys.filter((k) => this.cache.has(k)).map((key) => ({ key }))]);
      throw err;
    }
    return out;
  }

  /** Writes the dirty docs among `keys` that need not land together: one that cannot be encoded keeps nobody
   *  else's from the disk (finding 568). */
  private commitEach(keys: readonly string[]): void {
    const staged = keys.flatMap((k) => this.stageOr(k) ?? []);
    if (staged.length) this.applyStaged(staged);
  }

  /** Finding 1036: commitEach() with a turn of the loop after every FLUSH_SLICE_MS of encoding, like the sweep (flushAll): 200
   *  players on quests are over a hundred characters each 1.5 s, and nobody moved while all of them were written. */
  private async commitSliced(keys: readonly string[]): Promise<void> {
    let i = 0;
    while (i < keys.length) {
      const from = i, t0 = performance.now();
      const staged: StagedDoc[] = [];
      while (i < keys.length && i - from < FLUSH_SLICE_DOCS && (i === from || performance.now() - t0 < FLUSH_SLICE_MS)) {
        const st = this.stageOr(keys[i++]!);
        if (st) staged.push(st);
      }
      if (staged.length) this.applyStaged(staged);
      if (i < keys.length) await new Promise<void>((r) => setImmediate(r));
    }
  }

  /** stage(), or nothing for a doc that cannot be encoded: it stays marked for the next flush. */
  private stageOr(key: string): StagedDoc | undefined {
    try { return this.stage(key); } catch (err) {
      this.unstage([{ key }]);
      this.failed.add(key);
      metrics.persistFlushFailed.inc({ store: 'players' });
      if (!this.unsavable.has(key)) log('error', 'players.doc_unsavable', { player: key, error: String(err), stack: (err as Error)?.stack });
      this.unsavable.add(key);
      return undefined;
    }
  }
  /** OT3-3767: characters whose last write failed. Not merely `dirty`: that is whoever moved since the last sweep, and a stop writes them. */
  private readonly failed = new Set<string>();
  /** The characters a stop now would lose something of (as far as writing goes on failing). */
  failedWrites(): string[] {
    for (const k of this.failed) if (!this.unsaved(k)) this.failed.delete(k); // erased, restored; or still being made, which is never written
    return [...this.failed];
  }
  /** Said once per character (stageOr). */
  private readonly unsavable = new Set<string>();

  /** Writes staged docs in one players.db transaction; on failure they are dirty again.
   *  `also` runs in the same transaction (OT3-954: atomic.ts's redo record). */
  applyStaged(staged: readonly StagedDoc[], also?: (db: DatabaseSync) => void): boolean {
    try {
      const { rows } = tx(this.db, () => { const r = applyStagedRows(this.db, staged, this.now()); also?.(this.db); return r; });
      this.committed(staged);
      metrics.persistRows.inc({ store: 'players' }, rows);
      return true;
    } catch (err) {
      this.unstage(staged);
      for (const st of staged) this.failed.add(st.key);
      metrics.persistFlushFailed.inc({ store: 'players' }); // OT3-1714: the save-failure alert must see it
      log('error', 'players.flush_failed', { players: staged.map((s) => s.key), error: String(err) });
      return false;
    }
  }

  /** A staged write did not land: the docs are dirty again and their fact rows unknown. */
  unstage(staged: readonly { key: string; snap?: string }[]): void {
    for (const st of staged) {
      if (!this.cache.has(st.key)) continue;
      this.dirty.add(st.key);
      this.pressing.add(st.key);
      this.factRows.delete(st.key);
      if (st.snap !== undefined) this.lastSnapshot.delete(st.key);
    }
  }

  private committed(staged: readonly StagedDoc[]): void {
    for (const st of staged) {
      this.failed.delete(st.key);
      const doc = this.cache.get(st.key);
      let rows = st.wipe ? new Map<string, string>() : this.factRows.get(st.key);
      if (!rows) { this.factRows.delete(st.key); continue; }
      for (const c of st.del) rows.delete(c);
      for (const [c, j] of st.up) rows.set(c, j);
      this.factRows.set(st.key, rows);
      this.factsObj.set(st.key, doc?.facts);
    }
  }

  private nextRev(): number {
    this.lastRev = Math.max(Date.now(), this.lastRev + 1);
    return this.lastRev;
  }

  private stage(key: string): StagedDoc | undefined {
    // Still in character creation: keep the doc in memory and leave the dirty flag set, so the
    // first flush after ChargenComplete writes everything that happened meanwhile.
    if (this.creating.has(key)) return undefined;
    if (!this.dirty.has(key)) return undefined;
    if (this.writeFence) {
      // OT3-503: another layer holds this character now. Its copy is the truth; this one is
      // stale and is dropped, so the next read here comes from disk. A store error keeps the
      // doc dirty for the next flush instead.
      let ok: boolean;
      try { ok = this.writeFence(key); } catch (err) { log('warn', 'players.fence_check_failed', { player: key, error: String(err) }); return undefined; }
      if (!ok) { this.forget(key); return undefined; }
    }
    this.dirty.delete(key);
    this.pressing.delete(key);
    this.soonKeys.delete(key);
    const pending = this.debounce.get(key);
    if (pending) {
      clearTimeout(pending);
      this.debounce.delete(key);
    }
    const doc = this.cache.get(key);
    if (!doc) return undefined;
    if (this.erased(key)) {
      // Deleted from another process while this one still held it: not ours to bring back.
      this.forget(key);
      log('info', 'players.flush_dropped_erased', { player: key });
      return undefined;
    }
    const live = this.livePosition(key);
    if (live) doc.position = { ...live };
    if (this.content) doc.keyspace = [...this.content]; // OT3-265: what its keys index
    // One entry (OT3-41): the position replaces the map rather than joining it.
    // STAMPED, because "where you last stood" needs to know WHEN. Seeding a world you have
    // never visited picks the most recent entry, and with no timestamp that silently degraded
    // to object insertion order — which does NOT move when an existing key is rewritten, so a
    // player with several worlds could be seeded from the oldest one they had ever entered.
    if (doc.position) {
      doc.positions = { [this.worldId]: { ...doc.position, at: new Date().toISOString() } };
    }
    const now = this.now();
    const snapDue = now - this.lastSnapshotAt(key) >= SNAPSHOT_EVERY_MS;
    // FACTS: only the cells that changed (OT3-278). A full compare when the rows are unknown,
    // when doc.facts was replaced wholesale, or when a snapshot is due (the safety net for a
    // writer that changed a cell without touchFacts).
    const facts = doc.facts ?? {};
    const known = this.factRows.get(key);
    const marks = this.factMarks.get(key);
    const full = !known || marks === 'all' || snapDue || this.factsObj.get(key) !== doc.facts;
    const up: [string, string][] = [];
    const del: string[] = [];
    let factBytes = 0;
    const check = !known ? Object.keys(facts)
      : full ? new Set([...Object.keys(facts), ...known.keys()]) : (marks ?? []);
    for (const c of check) {
      const v = facts[c];
      if (!v || Object.keys(v).length === 0) { if (known?.has(c)) del.push(c); continue; }
      const j = JSON.stringify(v);
      factBytes += j.length;
      if (known?.get(c) !== j) up.push([c, j]);
    }
    this.factMarks.delete(key);
    const { facts: _facts, ...rest } = doc;
    const gains = this.liveGains(key);
    if (gains?.size) rest.gains = [...gains].map(([id, n]) => ({ id, n })); // finding 557
    const coins = this.liveCoins(key);
    if (coins !== 0) (rest.gains ??= []).push({ id: 'gold_001', n: coins, srv: true }); // OT3-2586
    const owed = this.liveOwed(key);
    if (owed?.length) rest.owed = owed.map(({ k, id, n, line, behind }) => ({ ...(k ? { k } : {}), id, n, ...(line ? { line } : {}), ...(behind ? { behind } : {}) })); // finding 1161
    const raised = this.liveRaises(key);
    if (raised?.length) rest.raises = [...(rest.raises ?? []), ...raised]; // finding 1381
    const json = JSON.stringify(rest);
    const bytes = json.length + (full ? factBytes : 0);
    metrics.persistDocBytes.observe({ store: 'players' }, json.length);
    if (bytes > DOC_WARN_BYTES && now - this.bigDocLogAt > 60_000) {
      this.bigDocLogAt = now;
      metrics.persistDocOversize.inc({ store: 'players' });
      log('warn', 'players.doc_large', { player: key, docBytes: json.length, factBytes, limit: DOC_WARN_BYTES });
    }
    let snap: string | undefined;
    if (snapDue) {
      // A snapshot is the WHOLE character, facts inline (`{}` when none), so a restore is too.
      snap = JSON.stringify({ ...rest, facts });
      this.lastSnapshot.set(key, now);
    }
    return { key, json, rev: this.nextRev(), wipe: !known, up, del, ...(snap !== undefined ? { snap } : {}) };
  }

  // OT3-184: one snapshot per character per SNAPSHOT_EVERY_MS, taken from what is flushed.
  private lastSnapshot = new Map<string, number>();
  private lastSnapshotAt(key: string): number {
    let last = this.lastSnapshot.get(key);
    if (last === undefined) {
      const row = this.db.prepare('SELECT MAX(ts) AS ts FROM snapshots WHERE key = ?').get(key) as { ts: number | null };
      last = row.ts ?? 0;
      this.lastSnapshot.set(key, last);
    }
    return last;
  }
  /** Test seam for the snapshot clock. */
  now: () => number = Date.now;

  /** Replace a character with its newest snapshot at or before `at`. The current doc is
   *  snapshotted first, so a restore can itself be undone. The caller disconnects the
   *  character BEFORE this: a live client would write its state straight back.
   *  Returns the snapshot's time, or undefined when there is none that old. */
  restoreTo(key: string, at: number): number | undefined {
    const row = this.db.prepare('SELECT ts, doc FROM snapshots WHERE key = ? AND ts <= ? ORDER BY ts DESC LIMIT 1')
      .get(key, at) as { ts: number; doc: string } | undefined;
    if (!row) return undefined;
    const current = this.db.prepare('SELECT doc FROM players WHERE key = ?').get(key) as { doc: string } | undefined;
    tx(this.db, () => {
      if (current) {
        const whole = readFullDoc(this.db, key, current.doc); // OT3-278: with its fact rows
        this.db.prepare('INSERT OR REPLACE INTO snapshots (key, ts, doc) VALUES (?, ?, ?)')
          .run(key, this.now(), JSON.stringify({ ...whole, facts: whole.facts ?? {} }));
        this.lastSnapshot.set(key, this.now());
      }
      // A snapshot from before OT3-278 with no `facts` key had none: say so, or rows survive.
      const snap = JSON.parse(row.doc) as PlayerDoc;
      this.db.prepare('INSERT OR REPLACE INTO players (key, doc) VALUES (?, ?)').run(key, JSON.stringify({ ...snap, facts: snap.facts ?? {} }));
      this.db.prepare('DELETE FROM player_facts WHERE key = ?').run(key);
      this.db.prepare('INSERT OR REPLACE INTO player_rev (key, rev) VALUES (?, ?)').run(key, this.nextRev());
    });
    // Drop what this process held, so the next read (the rejoin) comes off disk.
    this.forget(key);
    const pending = this.debounce.get(key);
    if (pending) { clearTimeout(pending); this.debounce.delete(key); }
    this.loadSync(key);
    return row.ts;
  }

  /** OT3-278: is this character key erased (a tombstone)? For the cell docs' pruning. */
  isErased(key: string): boolean {
    return this.erased(key);
  }

  /** Finding 2677: is there a record of this character? Not read into memory; a file that cannot be read says yes. */
  exists(key: string): boolean {
    if (this.cache.has(key)) return true;
    try { return this.db.prepare('SELECT 1 FROM players WHERE key = ?').get(key) !== undefined; }
    catch { return true; }
  }

  // OT3-87: a sweep reads the tombstones once instead of one SELECT per doc.
  private erasedSet?: Set<string>;
  private erased(key: string): boolean {
    if (this.erasedSet) return this.erasedSet.has(key);
    try { return this.db.prepare('SELECT 1 FROM erased WHERE key = ?').get(key) !== undefined; }
    catch { return false; }
  }

  /** False when something it took up is not on the disk now (finding 2811: then no made record may be taken for unused). */
  async flushAll(): Promise<boolean> {
    let all = true;
    // OT3-92: few transactions per sweep. OT3-278: SLICED -- a transaction takes docs until
    // FLUSH_SLICE_MS of encoding has passed, commits, and the loop gets a turn before the next.
    const keys = [...this.dirty];
    const t0 = performance.now();
    try {
      this.erasedSet = new Set((this.db.prepare('SELECT key FROM erased').all() as { key: string }[]).map((r) => r.key));
      let i = 0;
      while (i < keys.length) {
        const s0 = performance.now();
        const staged: StagedDoc[] = [];
        while (i < keys.length && (staged.length === 0 || performance.now() - s0 < FLUSH_SLICE_MS)) {
          const key = keys[i++]!, st = this.stageOr(key);
          if (st) staged.push(st);
          else if (this.dirty.has(key) && !this.creating.has(key)) all = false; // cannot be encoded, or nobody could say whose it is
        }
        if (staged.length && !this.applyStaged(staged)) all = false;
        if (i < keys.length) {
          this.erasedSet = undefined;
          await new Promise<void>((r) => setImmediate(r));
          this.erasedSet = new Set((this.db.prepare('SELECT key FROM erased').all() as { key: string }[]).map((r) => r.key));
        }
      }
    } catch (err) {
      all = false;
      for (const key of keys) if (this.cache.has(key)) { this.dirty.add(key); this.pressing.add(key); this.failed.add(key); }
      metrics.persistFlushFailed.inc({ store: 'players' });
      log('error', 'players.sweep_failed', { error: String(err) });
    } finally {
      this.erasedSet = undefined;
      metrics.persistFlush.observe({ store: 'players' }, (performance.now() - t0) / 1000);
    }
    void checkpointSoon(this.db); // OT3-954: off the event loop (persist/sqlite.ts, the disk worker); backups use VACUUM INTO
    return all;
  }

  // Docs stay cached after logout: they are tiny, getCached() must stay valid across a
  // supersede (the new session loads before the old one tears down), and rejoin is the
  // common case. Disk remains the crash-safe copy.

  async close(): Promise<void> {
    clearInterval(this.sweepTimer);
    for (const timer of this.debounce.values()) clearTimeout(timer);
    this.debounce.clear();
    if (this.soonTimer) { clearTimeout(this.soonTimer); this.soonTimer = undefined; }
    this.soonKeys.clear();
    await this.flushAll();
    // OT3-954: shutdown only -- the loop has nothing left to serve. Folds the WAL back now (the sweeps
    // leave it to the disk worker), so the files a stopped world leaves are one .db each.
    checkpoint(this.db);
  }

  /** The underlying database (persist/atomic.ts replays intents into it at boot). */
  get database(): DatabaseSync { return this.db; }

  /** OT3-954: the redo records a world left here (persist/atomic.ts), oldest first. */
  redoRows(world: string): { seq: number; why: string; cells: string }[] {
    return this.db.prepare('SELECT seq, why, cells FROM cell_redo WHERE world = ? ORDER BY seq').all(world) as { seq: number; why: string; cells: string }[];
  }

  /** OT3-954: drops a world's redo records once both files are known to be on the platter. */
  deleteRedo(world: string, seqs: readonly number[]): void {
    if (!seqs.length) return;
    tx(this.db, () => { const del = this.db.prepare('DELETE FROM cell_redo WHERE world = ? AND seq = ?'); for (const q of seqs) del.run(world, q); });
  }
}

/** OT3-454: a fresh journal revision (PlayerDoc.journalEpoch). */
export function newJournalEpoch(now = Date.now()): string {
  return `${now.toString(36)}.${Math.floor(Math.random() * 0x7fffffff).toString(36)}`;
}
