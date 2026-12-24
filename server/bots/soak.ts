// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Protocol-level soak / load harness: N bot clients driving realistic traffic (movement,
// chat, cell changes, object + container ops) against a real server for a sustained run.
//
// Deliberately NOT browser-based — no Chrome, no WASM heaps — so it can hammer the server
// with far more concurrent players than the browser harness can, and run on a busy machine.
// The browser suite proves the game works; this proves the server survives people playing it.
//
//   npx tsx bots/soak.ts [--bots 16] [--minutes 30] [--cells 4] [--port <n>]
//
// Phase D scaling modes (see server/README.md "Measured capacity"):
//   --onecell            every bot claims the SAME cellKey, so all are mutually visible
//                        and ONE of them holds actor authority for the cell. This is the
//                        hard case the spread-across-cells soak never exercises: pose
//                        fan-out is O(N) per client / O(N^2) aggregate, and every
//                        non-holder renders the cell's actors off one client's wire.
//   --ramp               hold 8 -> 16 -> 24 -> 32 bots in one cell (implies --onecell),
//                        reporting a full measurement row per step.
//   --steps 8,16,32      override the ramp ladder.
//   --step-minutes 3     hold time per ramp step.
//
// OT3-281 shapes and modes (see bots/README.md "Soak"):
//   --mixed 0.5          ONE process, two populations: that fraction of the fleet in the
//                        Balmora hub (the `balmora` keys), the rest on `spread20`. The step
//                        report splits the client-side numbers by group. Excludes --onecell,
//                        --ramp, --cellkeys and --cells.
//   --quests             (off by default, so capacity rows stay comparable) each bot owns a
//                        distinct stage of one of three soak quest ids, takes a DialogueLock
//                        on an NPC in its cell, writes ONLY its own progression (JournalEntry
//                        advancing plus one stale write, a story GlobalVarUpdate, a
//                        MemberVarUpdate on that NPC), releases the lock, and at the end of the
//                        run rejoins and reads back JournalSync / GlobalVarSync / its cell's
//                        WorldCellState.memberVars. A value from another bot's character is a
//                        cross-character LEAK and fails the run (bots/soak-plan.ts).
//   --quest-npc 300:0    the NPC refnum (index:contentFile) the quest bots talk to. Against a
//                        real peer use a real NPC of the cell; the default is synthetic.
//   --join-batch 8       bots registered concurrently per batch (argon2 is the join cost);
//                        bot numbering and placement do not depend on it. 1 = the old serial join.
//   --isolation          (OT3-278, off by default) bots on a small set of quests at DIFFERENT
//                        stages (cohort i % (stages+1), stage 0 = not started) act in shared
//                        cells: journal, story global, quest effects on phase-relevant refs
//                        (disable / kill / lock / unlock / additem). Every state crossing
//                        between characters -- seen live, in a resync, in the staff facts
//                        listing or after relog -- fails the run (bots/isolation.ts).
//   --iso-tables <dir>   phase tables to pick the quests from (the dir the server loads as
//                        OMW_PHASE_TABLES). Standalone default: a synthetic built-in table,
//                        written to a temp dir and handed to the spawned server. REQUIRED with
//                        --attach (a server without the table shares the refs).
//   --iso-quests a,b     quest ids to use from --iso-tables (default: the 3 with most refs here).
//   --iso-journal a,b    more quests, journal and story global only, for bots whose cell has no quest refs.
//   --iso-settle s       how long nothing may change in a quest cell before its start counts (default 15 with
//                        --attach, 0 without: no sim peer there). Before the fleet joins, so before the window.
//   --dressed            (needs a server with retail data) each bot has a race, a face and clothes or armour, as a player has.
//                        Without it a browser draws the bare template body: fewer parts, so a crowd looks cheaper than it is.
//   --admin-token <t>    admin API bearer token for the facts listing under --attach
//                        (standalone creates the first-run owner itself).
//   --layout with --cellkeys/--mixed: cluster = every bot within 1800 of its cell centre,
//                        spread = within 3800 (still inside the cell); unset = the legacy 2500.
//                        --layout on synthetic multi-cell keys is refused (it would do nothing).
//
// OT3-699 (the 100-player capacity soak, bots/soak-profiles.ts scale100):
//   --groups "seyda:40,balmora:35,vivecfq:25"  place the fleet in named groups of real cells
//                        (bots/soak-plan.ts GROUP_PRESETS: the three crowded towns and spread25,
//                        25 separate towns/camps with NPCs). Counts must add up to --bots; groups
//                        are interleaved so every join batch holds each in proportion; hops stay
//                        inside the bot's own group. Excludes --onecell, --ramp, --mixed, --cellkeys.
//   --admit-retry        a SERVER_FULL at entry (the admission valve, [simPeer] admitHeldCellsPerPeer
//                        / admitMinSimReal, or maxPlayers) is a QUEUE, not a drop: the bot redials
//                        on the client's backoff (5, 10, 20, 30 s ...) with its own account until
//                        let in or the run ends. Refusals, refused bots, the longest wait and the
//                        bots still queued at the end go in the step row ("admit"); a bot still
//                        queued at the end fails the run like a dropped one.
//   --queue-ok           (OT3-704, needs --admit-retry) a bot still in the valve's queue at the end
//                        is the expected outcome (one peer, more areas than its budget): it is
//                        reported in the row's "admit", not failed. The verdict then judges the
//                        queue (run-playtest-soak.sh --expect-queue). A dropped bot still fails.
//   --no-join-probe      skip the extra joiner at 60 % of the window (a server at maxPlayers = --bots
//                        would refuse it, which is the cap working, not a finding).
// Every attached run with --metrics-token also samples the per-slot peer series (sim/real, frame
// p99, held cells), the event-loop p99 and the container RSS every 10 s into --json as
// {"sample": ...} rows, and ends each step with a 5 s movement check (whose poses reached another
// bot; who /status lists in a cell): the step row's inWorld / observable / seenMoving.
//
// Exits nonzero if any assertion fails: unexpected disconnects, RSS growth past the
// threshold (leak), latency regression, lost broadcasts, or actor-state divergence.

import { spawn, type ChildProcess } from 'node:child_process';
import { execFile, execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MANIFEST, TestClient } from '../test/helpers';
import { containerCycle, dropOp, pickOp } from './soak-ops';
import { assignGroups, detectLeaks, inBatches, liveLeak, mixedShape, parseFraction, parseGroups, peerRegions, questPlan, SOAK_MEMBER_VAR,
  outfit, type PlacementGroup, type QuestPlan, type RegionSample } from './soak-plan';
import { MSG_PLAYER_MOVE_BATCH, MSG_ACTOR_MOVE_BATCH } from '../src/proto/envelope';
import { formatViolation, questLine, IsoSession, withJournalQuests, isoTableFromPhaseDir, syntheticIsoTable, writeIsoTableDir, type IsoTable } from './isolation';
import { unpackActorMoveBatch, unpackMoveBatch, type ActorEntry } from '../src/proto/movement';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

// Validated: a typo'd value used to sail through as NaN and silently produce a zero-length
// run that still printed PASS.
function arg(name: string, dflt: number): number {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return dflt;
  const raw = process.argv[i + 1];
  const n = Number(raw);
  if (raw === undefined || !Number.isFinite(n) || n < 0) throw new Error(`--${name} needs a non-negative number, got ${String(raw)}`);
  return n;
}

function listArg(name: string, dflt: number[]): number[] {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return dflt;
  const raw = process.argv[i + 1];
  if (!raw) throw new Error(`--${name} needs a comma-separated list`);
  const xs = raw.split(',').map((s) => Number(s.trim()));
  if (xs.some((n) => !Number.isInteger(n) || n < 1)) throw new Error(`--${name} must be positive integers, got "${raw}"`);
  for (let k = 1; k < xs.length; k++) if (xs[k]! <= xs[k - 1]!) throw new Error(`--${name} must be strictly increasing (the ramp only grows)`);
  return xs;
}

const RAMP = flag('ramp');
const ONECELL = flag('onecell') || RAMP; // a ramp is only meaningful inside one cell

// --layout decides whether interest management can help at all, and the two answers are
// very different products:
//   cluster (default) — every bot inside lodNearRadius of every other. A town square, a
//     market, a boss fight. The radius NEVER bites, everyone stays near-tier at 15 Hz, and
//     only the serialization/allocation wins apply. There is a nearest-K FLOOR but no
//     ceiling, so a real crowd defeats culling entirely. This is the number that decides
//     whether a headline player count is publishable.
//   spread — bots on a grid spanning several interest radii, so culling, the LOD tiers and
//     PlayerLeaveView all engage. This is the optimistic case.
const LAYOUT = (() => {
  const i = process.argv.indexOf('--layout');
  if (i === -1) return 'cluster';
  const v = process.argv[i + 1];
  if (v !== 'cluster' && v !== 'spread') throw new Error(`--layout must be cluster|spread, got ${String(v)}`);
  return v;
})();
const DRESSED = flag('dressed');
const LAYOUT_EXPLICIT = process.argv.includes('--layout');
const CLUSTER_RADIUS = 1800; // max pairwise 3600 < lodNearRadius 4096
const SPREAD_PITCH = 6000; // neighbours mid-tier, diagonals far-tier, corners culled

// Deterministic so a rerun places the same fleet. Cluster = golden-angle disc (even fill,
// no lattice artefacts); spread = square grid.
function layoutPos(i: number, n: number): { x: number; y: number } {
  if (LAYOUT === 'cluster') {
    const r = CLUSTER_RADIUS * Math.sqrt(n <= 1 ? 0 : i / (n - 1));
    const th = i * 2.399963229728653;
    return { x: r * Math.cos(th), y: r * Math.sin(th) };
  }
  const side = Math.ceil(Math.sqrt(n));
  return { x: (i % side) * SPREAD_PITCH, y: Math.floor(i / side) * SPREAD_PITCH };
}
const STEPS = RAMP ? listArg('steps', [8, 16, 24, 32]) : [arg('bots', 16)];
const STEP_MINUTES = RAMP ? arg('step-minutes', 3) : arg('minutes', 5);
const MAX_BOTS = STEPS[STEPS.length - 1]!;
// --cellkey lets --attach share a cell with real browser clients, whose cell is retail
// content ("-2,-9"), not the synthetic "0,0" the standalone ramp uses.
const ONE_CELL_KEY = (() => {
  const i = process.argv.indexOf('--cellkey');
  if (i === -1) return '0,0';
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) throw new Error('--cellkey needs a cell key, e.g. --cellkey -2,-9');
  return v;
})();
// Bots must stand where they SAY they stand. The layout is anchored at the claimed cell's
// centre, not at the world origin: with --cellkey -2,-9 (Seyda Neen) a bot posed at (0,0)
// is ~75k units from anyone actually in that cell, so interest culling correctly removes it
// and the crowd never reaches the client at all — a load test that applies no load, and a
// frame-rate measurement of an empty scene. Exterior cells are 8192 units square.
const CELL_SIZE = 8192;
const CELL_ORIGIN = (() => {
  const m = /^(-?\d+),(-?\d+)$/.exec(ONE_CELL_KEY);
  if (!m) return { x: 0, y: 0 }; // interior key: no world grid to anchor to
  return { x: (parseInt(m[1]!, 10) + 0.5) * CELL_SIZE, y: (parseInt(m[2]!, 10) + 0.5) * CELL_SIZE };
})();
// Bot names are account keys. Two soak processes attached to the SAME server both naming
// their bots soak0..soakN collide: the second registration supersedes the first session
// rather than adding a player, so the population silently stops growing. --prefix keeps
// concurrent waves distinct (see s43, which ramps by attaching successive waves).
const NAME_PREFIX = (() => {
  const i = process.argv.indexOf('--prefix');
  if (i === -1) return 'soak';
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) throw new Error('--prefix needs a value, e.g. --prefix wave2_');
  return v;
})();
// --server-password <pw>: the [server] password of an ATTACHED world, which is what lets a
// fake system peer be believed (backlog 87). Absent = no peer.
// The password a standalone --onecell run gives its own fake peer (backlog 492). Random per
// run: it is written into that run's throwaway config and never leaves the box.
const ONECELL_PEER_PASSWORD = `soak-${Math.random().toString(36).slice(2)}`;
const SERVER_PASSWORD = (() => {
  const i = process.argv.indexOf('--server-password');
  if (i === -1) return '';
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) throw new Error('--server-password needs a value');
  return v;
})();
// OT3-74/209: CAPACITY WITH THE PEER IN THE LOOP. Under --attach the server is a real one
// (tier2 image, sim peer running), so the bots alone cannot see what matters: the peer's
// frame interval, sim/real, its RSS and CPU. These flags let an attached run read them.
//   --metrics-token <t>  bearer token of the attached server's [metrics]; enables the scrape
//                        (peer frame p99, sim/real, held cells, loop p99, bytes out/session).
//   --container <name>   docker container the attached server runs in; RSS + CPU of its node
//                        and openmw (peer) processes are sampled per step via `docker exec ps`.
//   --cellkeys "a;b;c"   spread the fleet over these REAL cell keys (bot i -> key i % len),
//                        each bot anchored at its cell's centre plus the layout offset, and
//                        cell hops cycle through the list. Replaces the synthetic "k,0" keys,
//                        which the peer would have to load as open sea. See CELL_PRESETS.
//   --json <file>        append each step row as one JSON line (the record a sweep keeps).
function strArg(name: string): string {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return '';
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) throw new Error(`--${name} needs a value`);
  return v;
}
// Presets: `--cellkeys balmora` (one dense hub: Balmora's exterior and its neighbours) and
// `--cellkeys spread20` (20 exterior cells across the Bitter Coast, Ascadian Isles and West
// Gash, mutually out of interest range). Exterior cells only: the peer loads exteriors as
// a 3x3 grid around each anchor, so these are the expensive case.
const CELL_PRESETS: Record<string, string[]> = {
  balmora: ['-3,-2', '-2,-2', '-3,-3', '-2,-3'],
  spread20: [
    '-2,-9', '-1,-9', '-3,-7', '-5,-5', '-3,-2', '-6,-1', '-2,2', '-4,6', '-8,3', '-11,10',
    '0,-7', '2,-7', '3,-9', '5,-8', '6,-4', '1,-1', '3,2', '-1,6', '2,13', '6,12',
  ],
};
const CELL_KEYS: string[] = (() => {
  const v = strArg('cellkeys');
  if (!v) return [];
  const keys = CELL_PRESETS[v] ?? v.split(';').map((k) => k.trim()).filter(Boolean);
  for (const k of keys) if (!/^-?\d+,-?\d+$/.test(k)) throw new Error(`--cellkeys: "${k}" is not an exterior cell key`);
  return keys;
})();
const SCRAPE_TOKEN_ARG = strArg('metrics-token');
const CONTAINER = strArg('container');
const JSON_OUT = strArg('json');
// --content "a,b,c": the attached world's content list, in load order. A server with game
// data pins the list its peer loaded and refuses any other BAD_CONTENT, so bots must present
// it (names-and-order gate; read it off the server log's content.authoritative line).
const CONTENT_MANIFEST = strArg('content')
  ? strArg('content').split(',').map((name, idx) => ({ name: name.trim(), size: 0, idx }))
  : undefined;
// --mixed <hubFraction>: hub on the balmora keys, the rest on spread20, in one process.
const MIXED = process.argv.includes('--mixed') ? parseFraction(process.argv[process.argv.indexOf('--mixed') + 1]) : 0;
if (MIXED && (ONECELL || CELL_KEYS.length || process.argv.includes('--cells'))) {
  throw new Error('--mixed picks its own cells (balmora hub + spread20); it cannot be combined with --onecell, --ramp, --cellkeys or --cells');
}
// --layout used to be silently ignored outside --onecell. It now shapes the in-cell offset
// on real cell keys, and is refused where nothing would honour it.
if (LAYOUT_EXPLICIT && !ONECELL && !CELL_KEYS.length && !MIXED && !strArg('groups')) {
  throw new Error('--layout needs --onecell, --cellkeys or --mixed: on the synthetic multi-cell keys every bot stands at its cell origin and a layout would do nothing');
}
// --groups (OT3-699): named placement groups of real cells.
const GROUPS: PlacementGroup[] = strArg('groups') ? parseGroups(strArg('groups')) : [];
const GROUP_OF = GROUPS.length ? assignGroups(GROUPS) : [];
if (GROUPS.length && (ONECELL || MIXED || CELL_KEYS.length || process.argv.includes('--cells'))) {
  throw new Error('--groups picks its own cells; it cannot be combined with --onecell, --ramp, --mixed, --cellkeys or --cells');
}
if (GROUPS.length && GROUP_OF.length !== MAX_BOTS) {
  throw new Error(`--groups places ${GROUP_OF.length} bots but --bots is ${MAX_BOTS}: the counts must add up`);
}
const ADMIT_RETRY = flag('admit-retry');
if (ADMIT_RETRY && (flag('quests') || flag('isolation'))) {
  throw new Error('--admit-retry re-logs a refused bot in on a new session; --quests and --isolation track the first one, so they cannot be combined');
}
// OT3-704: a bot still queued at the end is the valve working, not a failure (see the header).
const QUEUE_OK = flag('queue-ok');
if (QUEUE_OK && !ADMIT_RETRY) throw new Error('--queue-ok needs --admit-retry (without it a refused bot is dropped, not queued)');
const JOIN_PROBE = !flag('no-join-probe');
const QUESTS = flag('quests');
const QUEST_NPC = (() => {
  const v = strArg('quest-npc') || '300:0';
  const m = /^(\d+):(\d+)$/.exec(v);
  if (!m) throw new Error(`--quest-npc needs index:contentFile, got ${v}`);
  return { index: Number(m[1]), contentFile: Number(m[2]) };
})();
const QUEST_NPC_REF = { __refnum: QUEST_NPC };
const QUEST_NPC_KEY = `c:${QUEST_NPC.index}:${QUEST_NPC.contentFile}`;
const JOIN_BATCH = Math.max(1, Math.floor(arg('join-batch', 8)));
const ISOLATION = flag('isolation');
const ISO_TABLES = strArg('iso-tables');
const ISO_JOURNAL = strArg('iso-journal') ? strArg('iso-journal').split(',').map((q) => q.trim()).filter(Boolean) : [];
const ISO_SETTLE_S = arg('iso-settle', arg('attach', 0) ? 15 : 0);
const ISO_QUESTS = strArg('iso-quests') ? strArg('iso-quests').split(',').map((q) => q.trim()).filter(Boolean) : [];
const ADMIN_TOKEN = strArg('admin-token');
const CELLS = ONECELL ? 1 : CELL_KEYS.length || arg('cells', 4);
// Where bot i starts, and the cell keys its hops cycle through. `keys` null = the synthetic
// "k,0" keys (no world grid to anchor to).
interface BotHome { group: string; keys: string[] | null; cell: number }
function botHome(i: number): BotHome {
  if (ONECELL) return { group: 'all', keys: [ONE_CELL_KEY], cell: 0 };
  if (MIXED) {
    const s = mixedShape(i, MIXED, CELL_PRESETS['balmora']!, CELL_PRESETS['spread20']!);
    const keys = CELL_PRESETS[s.group === 'hub' ? 'balmora' : 'spread20']!;
    return { group: s.group, keys, cell: keys.indexOf(s.cellKey) };
  }
  if (GROUPS.length) {
    const a = GROUP_OF[i]!;
    const g = GROUPS[a.group]!;
    return { group: g.name, keys: [...g.keys], cell: a.groupIndex % g.keys.length };
  }
  if (CELL_KEYS.length) return { group: 'all', keys: CELL_KEYS, cell: i % CELL_KEYS.length };
  return { group: 'all', keys: null, cell: i % CELLS };
}
const keyAt = (keys: string[] | null, cell: number): string => (keys ? keys[cell % keys.length]! : `${cell},0`);
const cellCount = (keys: string[] | null): number => (keys ? keys.length : CELLS);
// A bot in a real cell stands inside it: centre plus a small deterministic offset (well inside
// the 8192-unit cell), so the cell it claims is the cell it is in.
const IN_CELL_RADIUS = !LAYOUT_EXPLICIT ? 2500 : LAYOUT === 'cluster' ? CLUSTER_RADIUS : 3800;
function spreadPos(cellKey: string, i: number): { x: number; y: number } {
  const [cx, cy] = cellKey.split(',').map(Number) as [number, number];
  const th = i * 2.399963229728653;
  // A room (its key is a name) has no place on the map: they stand round its middle.
  if (!/^-?\d+,-?\d+$/.test(cellKey)) return { x: 40 * Math.sqrt(i % 16) * Math.cos(th), y: 40 * Math.sqrt(i % 16) * Math.sin(th) };
  const r = IN_CELL_RADIUS * Math.sqrt((i % 16) / 16);
  return { x: (cx + 0.5) * CELL_SIZE + r * Math.cos(th), y: (cy + 0.5) * CELL_SIZE + r * Math.sin(th) };
}
function homePos(h: BotHome, i: number): { x: number; y: number } {
  if (ONECELL) {
    const l = layoutPos(i, MAX_BOTS);
    return { x: CELL_ORIGIN.x + l.x, y: CELL_ORIGIN.y + l.y };
  }
  return h.keys ? spreadPos(keyAt(h.keys, h.cell), i) : { x: h.cell * CELL_SIZE, y: 0 };
}
// A position inside `cellKey`: its centre plus the bot's offset for an exterior key, the
// soak's own origin otherwise (interior keys and the synthetic "k,0" ones).
function spreadPosOrOrigin(cellKey: string, i: number): { x: number; y: number } {
  if (cellKey === ONE_CELL_KEY) return CELL_ORIGIN;
  const synth = /^(\d+),0$/.exec(cellKey);
  if (synth && !CELL_KEYS.length && !MIXED) return { x: Number(synth[1]) * CELL_SIZE, y: 0 };
  return /^-?\d+,-?\d+$/.test(cellKey) ? spreadPos(cellKey, i) : { x: 0, y: 0 };
}
const MOVE_HZ = 15; // matches the real client's sampler
const SAMPLE_MS = 10_000; // metrics cadence
const SETTLE_MS = 15_000; // discarded head of each step: joins are not steady state

// One measurement row per ramp step. Bandwidth is per-CLIENT inbound, because that is the
// number that breaks first: every occupant's pose fans out to every other occupant.
interface StepRow {
  n: number;
  alive: number;
  rssMb: number;
  cpuPct: number;
  botCpuPct: number; // harness self-load; a capacity claim is void if this is pegged
  // Post-D-fix shed counters: where a crowded cell used to DISCONNECT the authority holder
  // it now drops stale-tolerant frames instead, so these must be read to know it happened.
  layout: string;
  visPeersMean: number; // peers actually relayed to each client — culling's read-out
  visPeersMax: number;
  leaveViews: number;
  moveShed: number;
  actorShed: number;
  bpDropped: number;
  bufferedKb: number;
  rxKbMean: number;
  rxKbMax: number;
  aggKbSec: number;
  playerBatchHz: number;
  playerEntryHz: number; // poses per second per client — the O(N) term
  actorBatchHz: number;
  actorSentHz: number;
  actorDropPct: number | null;
  growJoinMs: number;
  probeWelcomeMs: number;
  probeFirstBatchMs: number;
  pingMean: number;
  pingMax: number;
  // null = there was no actor stream to measure (spread mode), NOT zero divergence.
  divergent: number | null;
  worstLag: number | null;
  // OT3-74/209 peer-in-the-loop columns. NaN = not measured (no --metrics-token/--container).
  peerFrameP99: number; // worst region's frame-interval p99 at window end, ms (50 = on pace)
  peerSimReal: number; // worst (lowest) region sim/real ratio
  peerHeldCells: number;
  peerActors: number;
  loopP99Ms: number; // server event-loop delay p99 over the window
  bytesOutPerSession: number; // server-side bytes/s/session over the window
  relayChecksHz: number;
  opQueueDepth: number;
  peerRssMb: number;
  peerCpuPct: number;
  nodeRssMb: number;
  nodeCpuPct: number;
  // --mixed / --groups: the client-side numbers per group. Absent otherwise.
  groups?: Record<string, { n: number; rxKbMean: number; rxKbMax: number; playerEntryHz: number; visPeersMean: number }>;
  // OT3-699: the end-of-step movement check (5 s). inWorld: live bots /status lists in a cell
  // (NaN = /status unreadable); observable: live bots sharing their cell with another live bot;
  // seenMoving: of those, the ones whose poses reached another bot in the check.
  inWorld: number;
  observable: number;
  seenMoving: number;
  // OT3-699: worst 10-s sample of the window (the soak's own scrapes reset the gauge, so the end
  // value alone covers only the last sample interval); also folded into loopP99Ms.
  loopP99MaxMs: number;
  // OT3-699 --admit-retry: entries refused with SERVER_FULL (every attempt), distinct bots refused,
  // bots still queued at the end of the step, the longest wait (s, ongoing waits included).
  admit?: { refusals: number; botsRefused: number; stillQueued: number; longestWaitS: number };
}

/** One {"sample": ...} row of --json (OT3-699): per-slot peer figures every 10 s. */
interface TimelineSample {
  s: number; // seconds since the run started
  win: boolean; // inside a measurement window (after the settle)
  alive: number;
  queued: number;
  regions: Record<string, RegionSample>;
  loopP99Ms: number;
  peerRssMb: number;
  nodeRssMb: number;
  peers: number;
}

// Synthetic actor load for the correctness invariant. 16 actors at the client's own move
// rate is a plausibly-populated retail cell; the holder alone pays the send cost and every
// other occupant pays the receive cost, which is exactly the TES3MP per-cell-authority
// shape we are trying to falsify.
const ACTOR_COUNT = 16;
// > the widest LOD stride (far tier = every 15th tick), so every peer gets at least one.
const ACTOR_FLUSH_FRAMES = 20;
const ACTOR_REFS = Array.from({ length: ACTOR_COUNT }, (_, i) => ({ index: 1000 + i, contentFile: 0 }));
const refKey = (r: { index: number; contentFile: number }) => `${r.contentFile}:${r.index}`;

const METRICS_TOKEN = 'soak-scrape';
const CPUPROF = (() => {
  const i = process.argv.indexOf('--cpuprof');
  if (i === -1) return '';
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) throw new Error('--cpuprof needs an output directory');
  return v;
})();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Scrapes the counters a crowded cell is expected to move. Returns 0 for a series the
// server has never incremented (Prometheus omits untouched label sets), which is the
// honest reading — but a scrape that FAILS must never be silently reported as zero.
async function scrapeMetrics(port: number): Promise<Record<string, number>> {
  const token = SCRAPE_TOKEN_ARG || METRICS_TOKEN;
  const res = await fetch(`http://127.0.0.1:${port}/metrics`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`/metrics scrape failed: ${res.status} ${res.statusText}`);
  const out: Record<string, number> = {
    move_shed: 0, actor_shed: 0, bp_move: 0, bp_actor: 0, buffered: 0, rate_msgs: 0, rate_bytes: 0,
    // Peer series are per region: the worst region is the one that sets capacity. NaN, not
    // 0, when no region reports -- "no peer sample" must never read as "a 0 ms frame".
    peer_frame_p99: NaN, peer_sim_real: NaN, peer_held: 0, peer_actors: 0, peer_up: 0,
    loop_p99: NaN, bytes_out: 0, sessions: 0, relay_checks: 0, op_queue: 0,
  };
  const worst = (k: string, v: number, hi: boolean) => {
    const cur = out[k]!;
    out[k] = Number.isNaN(cur) ? v : (hi ? Math.max(cur, v) : Math.min(cur, v));
  };
  for (const line of (await res.text()).split('\n')) {
    if (line.startsWith('#') || !line.trim()) continue;
    const sp = line.lastIndexOf(' ');
    const key = line.slice(0, sp);
    const val = Number(line.slice(sp + 1));
    if (!Number.isFinite(val)) continue;
    if (key === 'omwmp_rate_limited_total{budget="move_shed"}') out['move_shed'] = val;
    else if (key === 'omwmp_rate_limited_total{budget="actor_shed"}') out['actor_shed'] = val;
    else if (key === 'omwmp_rate_limited_total{budget="msgs"}') out['rate_msgs'] = val;
    else if (key === 'omwmp_rate_limited_total{budget="bytes"}') out['rate_bytes'] = val;
    else if (key === 'omwmp_backpressure_dropped_total{kind="move"}') out['bp_move'] = val;
    else if (key === 'omwmp_backpressure_dropped_total{kind="actor"}') out['bp_actor'] = val;
    else if (key === 'omwmp_outbound_buffered_bytes') out['buffered'] = val;
    else if (key.startsWith('omwmp_peer_frame_interval_ms{') && key.includes('quantile="0.99"')) worst('peer_frame_p99', val, true);
    else if (key.startsWith('omwmp_peer_sim_real_ratio{')) worst('peer_sim_real', val, false);
    else if (key.startsWith('omwmp_peer_held_cells{')) out['peer_held']! += val;
    else if (key.startsWith('omwmp_peer_active_actors{')) out['peer_actors']! += val;
    else if (key.startsWith('omwmp_peer_up{')) out['peer_up']! += val;
    else if (key === 'omwmp_event_loop_delay_p99_seconds') out['loop_p99'] = val;
    else if (key === 'omwmp_bytes_out_total') out['bytes_out'] = val;
    else if (key === 'omwmp_sessions_in_world') out['sessions'] = val;
    else if (key === 'omwmp_relay_checks_total') out['relay_checks'] = val;
    else if (key === 'omwmp_op_queue_depth') out['op_queue'] = val;
  }
  return out;
}

// Sampled RSS + CPU-seconds of the server process. `ps` is portable enough here (macOS +
// Linux both accept these) and avoids instrumenting the server itself. CPU is taken as
// accumulated cpu TIME, not ps's %cpu: %cpu is a decaying average over an unspecified
// window, so per-step attribution needs a delta over a known interval.
function procStat(pid: number | undefined): { rssMb: number; cpuSec: number } {
  if (pid === undefined) return { rssMb: NaN, cpuSec: NaN };
  try {
    const out = execFileSync('ps', ['-o', 'rss=,time=', '-p', String(pid)]).toString().trim();
    const [rss, time] = out.split(/\s+/);
    const parts = (time ?? '').split(/[:]/).map(Number).reverse(); // ss(.ff), mm, hh
    const cpuSec = (parts[0] ?? 0) + (parts[1] ?? 0) * 60 + (parts[2] ?? 0) * 3600;
    return { rssMb: Number(rss) / 1024, cpuSec };
  } catch {
    return { rssMb: NaN, cpuSec: NaN };
  }
}

// RSS + accumulated CPU of the processes inside an attached server's container, split into
// node (server/gateway) and openmw (the sim peers). `ps time=` is [dd-]hh:mm:ss.
interface ContainerStat { nodeRssMb: number; nodeCpuSec: number; peerRssMb: number; peerCpuSec: number; peers: number }
function containerStat(): ContainerStat | null {
  if (!CONTAINER) return null;
  let out = '';
  try { out = execFileSync('docker', ['exec', CONTAINER, 'ps', '-eo', 'rss=,time=,args=']).toString(); } catch { return null; }
  return parseContainerPs(out);
}
const execFileP = promisify(execFile);
/** containerStat without blocking the bots' event loop (the 10-s timeline samples). */
async function containerStatAsync(): Promise<ContainerStat | null> {
  if (!CONTAINER) return null;
  try { return parseContainerPs((await execFileP('docker', ['exec', CONTAINER, 'ps', '-eo', 'rss=,time=,args='], { timeout: 8_000 })).stdout); } catch { return null; }
}
function parseContainerPs(out: string): ContainerStat {
  const st: ContainerStat = { nodeRssMb: 0, nodeCpuSec: 0, peerRssMb: 0, peerCpuSec: 0, peers: 0 };
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(?:(\d+)-)?(\d+):(\d+):(\d+)\s+(.*)$/.exec(line);
    if (!m) continue;
    const mb = Number(m[1]) / 1024;
    const sec = Number(m[2] ?? 0) * 86400 + Number(m[3]) * 3600 + Number(m[4]) * 60 + Number(m[5]);
    const argv = m[6]!;
    if (/\bopenmw\b/.test(argv) && !/node/.test(argv)) { st.peerRssMb += mb; st.peerCpuSec += sec; st.peers++; }
    else if (/\bnode\b/.test(argv)) { st.nodeRssMb += mb; st.nodeCpuSec += sec; }
  }
  return st;
}

function rssMb(pid: number | undefined): number {
  return procStat(pid).rssMb;
}

async function waitHealth(port: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error('server never became healthy');
}

async function freePort(): Promise<number> {
  const net = await import('node:net');
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
}

interface Bot {
  name: string;
  client: TestClient;
  playerId: number;
  index: number;
  group: string;
  keys: string[] | null;
  cell: number;
  cellKey: string;
  // --quests: this bot's plan, the cell its NPC local was written in, and whether the whole
  // lock -> writes -> release cycle completed at least once.
  quest?: QuestPlan;
  questCell?: string;
  questDone: boolean;
  questBusy: boolean;
  x: number;
  y: number;
  chatsSeen: number;
  disconnected: boolean;
  // --admit-retry: when the current wait in the SERVER_FULL queue started (undefined = not queued).
  queuedSince?: number;
  // --- wire instrumentation (own ws listener; independent of TestClient's inbox) --------
  rxBytes: number;
  rxFrames: number;
  rxPlayerBatches: number;
  rxPlayerEntries: number;
  rxActorBatches: number;
  // Actor state as this bot would render it: refKey -> last pose seen. The holder encodes a
  // monotonic broadcast sequence in pose.x, so `seqsSeen` measures LOSS and `actors`
  // measures AGREEMENT after quiescence.
  baseX: number;
  baseY: number;
  // Distinct peers whose poses actually reached this bot in the window — the direct
  // read-out of interest management (cluster: everyone; spread: the culled subset).
  sendersSeen: Set<number>;
  actors: Map<string, { x: number; y: number; z: number }>;
  seqsSeen: Set<number>;
  badEpoch: number;
}

// Counts every inbound frame at the socket, before TestClient decodes it. Bytes are
// application payload only — the ws frame header adds ~2-6 B on top of each, which is why
// frame counts are reported alongside.
function instrument(b: Bot): void {
  b.client.ws.on('message', (data: Buffer, isBinary: boolean) => {
    b.rxBytes += data.length;
    b.rxFrames++;
    if (!isBinary || data.length < 6) return;
    const type = data.readUInt16LE(0);
    const payload = data.subarray(6);
    if (type === MSG_PLAYER_MOVE_BATCH) {
      b.rxPlayerBatches++;
      try {
        const entries = unpackMoveBatch(payload);
        b.rxPlayerEntries += entries.length;
        for (const e of entries) b.sendersSeen.add(e.id);
      } catch (err) {
        throw new Error(`[${b.name}] undecodable PlayerMoveBatch: ${String(err)}`);
      }
    } else if (type === MSG_ACTOR_MOVE_BATCH) {
      b.rxActorBatches++;
      let batch;
      try {
        batch = unpackActorMoveBatch(payload);
      } catch (err) {
        throw new Error(`[${b.name}] undecodable ActorMoveBatch: ${String(err)}`);
      }
      for (const e of batch.entries) {
        b.actors.set(refKey(e.ref), { x: e.pose.x, y: e.pose.y, z: e.pose.z });
        b.seqsSeen.add(e.pose.x); // x carries the holder's broadcast sequence
      }
    }
  });
}

// TestClient retains every decoded frame forever. At 32 bots in one cell that is tens of
// thousands of batches per minute per bot, and the BOT process OOMs long before the server
// does — which would read as a server capacity limit. The move batches are consumed by the
// listener above, so drop the retained copies; the end-of-run invariants only use `events`.
function trimInboxes(bots: Bot[]): void {
  for (const b of bots) {
    b.client.inbox.batches.length = 0;
    b.client.inbox.actorBatches.length = 0;
  }
}

async function main(): Promise<void> {
  // testhost.mjs, NOT server.mjs: main.ts refuses to boot without game data, a peer binary
  // and a server password, so spawning it here failed at "server never became healthy" from
  // the moment that mandate landed. src/testhost.ts is the same server via the code-only
  // requireGameData seam. NOTE it has no sim peer, so an attached run measures the SERVER
  // under player load — actor authority needs a scenario that stands a peer up itself.
  const dist = join(ROOT, 'dist', 'testhost.mjs');

  // --attach <port>: drive an ALREADY-RUNNING server instead of spawning one, so the
  // browser scenario harness can put bot load on the same server its real clients are on.
  // The attached server's memory belongs to someone else, so RSS/CPU rows read NaN and the
  // leak/RSS gates below are skipped — this mode measures the CLIENTS, not the host.
  const ATTACH = arg('attach', 0);
  // Only a spawned server needs the bundle: run-playtest-soak.sh attaches to a container and
  // needs nothing but `npm ci` (OT3-308: the first real run died here on a fresh checkout).
  if (!ATTACH && !existsSync(dist)) throw new Error('run `npm run build` first (dist/testhost.mjs missing)');
  // --isolation: the quest table, over every cell a bot can stand in (homes and hop cycles).
  let isoTable: IsoTable | null = null;
  let isoTableDir = '';
  if (ISOLATION) {
    const keys = new Set<string>();
    for (let i = 0; i < MAX_BOTS; i++) {
      const h = botHome(i);
      for (let c = 0; c < (ONECELL ? 1 : cellCount(h.keys)); c++) keys.add(keyAt(h.keys, ONECELL ? 0 : c));
    }
    // Wire keys come from the content list the bots present: --content, or the test manifest
    // (helpers.ts MANIFEST) a standalone world adopts from its first client. An attached world
    // pins its own list, so there it must be given.
    if (ATTACH && !CONTENT_MANIFEST) throw new Error('--isolation with --attach needs --content (the server log\'s content.authoritative list): the iso refs\' wire keys are derived from it');
    const isoContent = (CONTENT_MANIFEST ?? MANIFEST).map((m) => m.name);
    if (ISO_TABLES) {
      isoTable = isoTableFromPhaseDir(ISO_TABLES, [...keys], isoContent, ISO_QUESTS);
      if (!isoTable) throw new Error(`--iso-tables ${ISO_TABLES}: no phase-refs.json / phase-ref-effects.json there`);
      if (!isoTable.refs.length) throw new Error(`--iso-tables: no single-stage quest ref with a supported op in the bots' cells (${[...keys].slice(0, 6).join('; ')}...); pick other --cellkeys or --iso-quests`);
      isoTable = withJournalQuests(isoTable, ISO_TABLES, ISO_JOURNAL);
      isoTableDir = ISO_TABLES;
    } else if (ATTACH) {
      throw new Error('--isolation with --attach needs --iso-tables <the dir the server loaded as OMW_PHASE_TABLES>: a server without the table treats the refs as shared world');
    } else {
      isoTable = syntheticIsoTable([...keys], isoContent);
      isoTableDir = writeIsoTableDir(mkdtempSync(join(tmpdir(), 'omw-mp-iso-tables-')), isoTable);
    }
    console.log(`[iso] table ${isoTable.source}: quests ${isoTable.quests.map((q) => `${q.id}[${q.stages.join(',')}]`).join(' ')}, ${isoTable.refs.length} refs in ${new Set(isoTable.refs.map((r) => r.cellKey)).size} cells`);
  }
  let dataDir = '';
  let server: ChildProcess | null = null;
  let port = ATTACH;
  if (!ATTACH) {
    dataDir = mkdtempSync(join(tmpdir(), 'omw-mp-soak-'));
    // Every bot dials from 127.0.0.1, so the production per-IP caps (3 conns, 5 logins/min)
    // would refuse the fleet before any load is applied. Those limits are exercised by
    // ratelimit.test.ts; here we want throughput. maxPlayers is raised to match the fleet.
    writeFileSync(
      join(dataDir, 'config.toml'),
      // A HOLDER FOR THE ONE-CELL MODE (backlog 492). Under peer-everywhere no player is
      // ever granted a cell, so a standalone --onecell run has nobody holding the cell it
      // crowds and died before the first step. testhost has no sim peer, so the mode brings
      // its own: the fake system peer below needs a [server] password to be let in at all.
      `[server]\nmaxPlayers = ${Math.max(64, MAX_BOTS * 2)}\n`
      + (ONECELL ? `password = "${ONECELL_PEER_PASSWORD}"\n` : '') + `\n` +
      `[limits]\nmaxConnsPerIp = ${MAX_BOTS * 4 + 8}\nloginPerMinPerIp = 100000\n\n` +
      // Shed and backpressure are the whole point of a crowded-cell ramp: without the
      // scrape the run cannot tell "nothing was dropped" from "drops were invisible".
      `[metrics]\nenabled = true\ntoken = "${METRICS_TOKEN}"\n`,
    );
    port = arg('port', 0) || (await freePort());
    // --cpuprof <dir>: run the server under V8's sampling profiler so a step's CPU can be
    // ATTRIBUTED (per-peer ws.send vs roster.inWorld vs codec) instead of just totalled.
    // The profile is only written on a clean exit, so teardown waits for SIGTERM below.
    const profArgs = CPUPROF ? ['--cpu-prof', '--cpu-prof-dir', CPUPROF] : [];
    server = spawn(process.execPath, [...profArgs, dist, '--data', dataDir, '--port', String(port)], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: isoTableDir ? { ...process.env, OMW_PHASE_TABLES: isoTableDir } : process.env,
    });
    const serverLog: string[] = [];
    server.stdout?.on('data', (d) => serverLog.push(String(d)));
    server.stderr?.on('data', (d) => serverLog.push(String(d)));
  }
  const serverPid = server?.pid;

  const failures: string[] = [];
  const bots: Bot[] = [];
  let fakePeer: TestClient | null = null;
  // OT3-699 --admit-retry: sessions of queued bots still redialing, and the switch that stops them.
  const redials = new Set<TestClient>();
  let stopping = false;
  let iso: IsoSession | null = null;

  try {
    await waitHealth(port, 15_000);
    console.log(
      `[soak] server pid=${serverPid ?? 'attached'} port=${port} steps=${STEPS.join('->')} stepMinutes=${STEP_MINUTES} ` +
      `cells=${ONECELL ? `1 (${ONE_CELL_KEY})` : MIXED ? `mixed (hub ${MIXED} on balmora, rest on spread20)` : CELLS}${RAMP ? ' [ramp]' : ''}${QUESTS ? ' [quests]' : ''}${ISOLATION ? ' [isolation]' : ''} joinBatch=${JOIN_BATCH}`,
    );
    // --server-password <pw>: stand up a FAKE system peer holding the soak cell, so the
    // bots' object/container traffic also crosses the peer relay (backlog 87). Only with a
    // password: an unset one refuses every system connection, and standalone runs set none.
    // It answers the wire and simulates nothing — a smoke tool, not the sim peer.
    const peerPassword = SERVER_PASSWORD || (!ATTACH && ONECELL ? ONECELL_PEER_PASSWORD : '');
    if (peerPassword) {
      fakePeer = await TestClient.simPeer(port, peerPassword, `${NAME_PREFIX}peer`);
      fakePeer.sendCellChange(ONE_CELL_KEY, CELL_ORIGIN.x, CELL_ORIGIN.y, 0);
      console.log('[soak] fake system peer connected (holds the cell, simulates nothing): '
        + 'the bots are receivers and the actor columns read zero -- this mode measures the '
        + 'PLAYER fan-out of a crowded cell (backlog 492)');
    }

    if (isoTable) {
      iso = new IsoSession({
        everyQuest: ISO_JOURNAL.length > 0,
        port, table: isoTable, manifest: CONTENT_MANIFEST, settleMs: ISO_SETTLE_S * 1000,
        metricsToken: ATTACH ? (SCRAPE_TOKEN_ARG || undefined) : METRICS_TOKEN,
        adminToken: ATTACH ? (ADMIN_TOKEN || undefined) : 'auto',
      });
      await iso.baseline(); // before any bot acts
    }
    const samples: { t: number; rss: number; latency: number }[] = [];
    const rows: StepRow[] = [];
    const t0 = Date.now();
    let tick = 0;
    let chatsSent = 0;
    let journalStage = 0;
    let recordsRequested = 0;
    let actorSeq = 0;
    let actorPaused = true; // the holder only broadcasts inside a measured window
    let holderEpoch: number | undefined;
    // Backlog 492: under peer-everywhere the cell is held by the server's own peer, so the
    // bots are receivers and the holder-side half of --onecell does not apply.
    let peerHeld = false;
    let rssStart = NaN;
    const authVerified = new Set<string>(); // non-holders whose ActorAuthorityInfo has landed
    // OT3-699: the per-slot timeline (sampled every SAMPLE_MS while metrics are scrapeable), the
    // measurement-window flag it is tagged with, and the admission queue's tally.
    const timeline: TimelineSample[] = [];
    let inWindow = false;
    const admit = { refusals: 0, refused: new Set<number>(), waitsMs: [] as number[] };
    const queuedNow = (): number => bots.filter((b) => b && b.queuedSince !== undefined).length;
    const sampleTimeline = async (elapsedMs: number): Promise<void> => {
      const win = inWindow;
      let text = '';
      try {
        const res = await fetch(`http://127.0.0.1:${port}/metrics`, { headers: { Authorization: `Bearer ${SCRAPE_TOKEN_ARG}` } });
        if (!res.ok) return;
        text = await res.text();
      } catch { return; }
      const { regions, loopP99Ms } = peerRegions(text);
      const c = await containerStatAsync();
      const sample: TimelineSample = {
        s: Math.round(elapsedMs / 1000), win, alive: bots.filter((b) => b && !b.disconnected).length, queued: queuedNow(),
        regions, loopP99Ms, peerRssMb: c ? c.peerRssMb : NaN, nodeRssMb: c ? c.nodeRssMb : NaN, peers: c ? c.peers : NaN,
      };
      timeline.push(sample);
      if (JSON_OUT) appendFileSync(JSON_OUT, JSON.stringify({ t: new Date().toISOString(), sample }) + '\n');
    };

    // --- admission queue (--admit-retry) --------------------------------------------------
    // A SERVER_FULL at entry is the valve (or maxPlayers) queueing the player: the real client
    // redials on its backoff ladder with a parked resume ticket. The bot does the same with its
    // own account until it is let in or the run ends.
    const REDIAL_MS = [5_000, 10_000, 20_000, 30_000];
    const watchClose = (bot: Bot, client: TestClient): void => {
      void client.whenClosed.then(() => {
        if (bot.client !== client) return; // a superseded session
        bot.disconnected = true;
        if (ADMIT_RETRY && !stopping && /SessionDisconnect SERVER_FULL/.test(client.closeInfo)) {
          admit.refusals++;
          admit.refused.add(bot.index);
          bot.queuedSince ??= Date.now();
          void redial(bot);
        }
      });
    };
    const redial = async (bot: Bot): Promise<void> => {
      for (let k = 0; !stopping; k++) {
        await sleep(REDIAL_MS[Math.min(k, REDIAL_MS.length - 1)]!);
        if (stopping) return;
        let c: TestClient | undefined;
        try {
          c = await TestClient.connect(port);
          redials.add(c);
          c.simulatesActors = !ATTACH;
          c.hello(CONTENT_MANIFEST);
          await c.waitJson('SessionHelloOk', 15_000);
          c.login(bot.name, 'hunter22');
          const w = await c.waitJson('SessionWelcome', 15_000);
          c.sendJson({ t: 'SessionReady' });
          // OT3-704: placed at once, as the client does once Joined: a bot with no saved cell is
          // judged by the valve at this first placement, not at Ready. Either refusal arrives at
          // once; a session still open after this is in the world.
          const p = homePos(botHome(bot.index), bot.index);
          const home = botHome(bot.index).cell;
          const homeKey = keyAt(bot.keys, home);
          c.sendCellChange(homeKey, p.x, p.y, 0);
          const refused = await c.waitDisconnect('SERVER_FULL', 3_000).then(() => true, () => c!.isClosed);
          redials.delete(c);
          if (refused || stopping) {
            if (refused) admit.refusals++;
            c.ws.close();
            continue;
          }
          bot.client = c;
          bot.playerId = w['playerId'] as number;
          instrument(bot);
          bot.cell = home;
          bot.cellKey = homeKey;
          bot.x = p.x; bot.y = p.y;
          admit.waitsMs.push(Date.now() - (bot.queuedSince ?? Date.now()));
          bot.queuedSince = undefined;
          bot.disconnected = false;
          watchClose(bot, c);
          return;
        } catch {
          if (c) { redials.delete(c); try { c.ws.close(); } catch {} }
        }
      }
    };

    // --- fleet ---------------------------------------------------------------------------
    const joinBot = async (i: number): Promise<number> => {
      if (bots[i]) throw new Error(`bot ${i} joined twice`);
      const name = `${NAME_PREFIX}${i}`;
      const t = Date.now();
      const client = await TestClient.connect(port);
      // Honest capability. In standalone/--onecell the fleet DOES simulate — bot 0 holds the
      // cell and streams synthesised actor poses — so it claims the capability. Under
      // --attach it does not: a real browser client is the holder, and the bots are pure
      // fan-out load that never send an ActorMoveBatch. Claiming it there would let a bot
      // win the fitness election and freeze every NPC in the cell for the real players,
      // which is exactly the failure s42 was reporting.
      client.simulatesActors = !ATTACH;
      const { playerId } = await client.joinAsNew(name, undefined, CONTENT_MANIFEST);
      const welcomeMs = Date.now() - t;
      if (DRESSED) { // the pack first: the server takes off what it does not hold
        const o = outfit(i);
        client.sendEvent('PlayerAppearance', { ...o.appearance, name });
        client.sendEvent('PlayerInventory', { items: o.worn.map(([, id]) => ({ id, n: 1 })) });
        client.sendEvent('PlayerEquipment', { slots: new Map<number, string>(o.worn) });
      }
      // Laid out against the FINAL fleet size so positions never shift as the ramp grows —
      // a moving layout would change every pairwise distance mid-run and make the LOD tier
      // mix incomparable between steps.
      const home = botHome(i);
      const cell = home.cell;
      const cellKey = keyAt(home.keys, cell);
      const base = homePos(home, i);
      client.sendCellChange(cellKey, base.x, base.y, 0);
      const bot: Bot = {
        name, client, playerId, index: i, group: home.group, keys: home.keys, cell, cellKey,
        quest: QUESTS ? questPlan(i) : undefined, questDone: false, questBusy: false,
        x: base.x, y: base.y, baseX: base.x, baseY: base.y,
        chatsSeen: 0, disconnected: false,
        rxBytes: 0, rxFrames: 0, rxPlayerBatches: 0, rxPlayerEntries: 0, rxActorBatches: 0,
        sendersSeen: new Set(), actors: new Map(), seqsSeen: new Set(), badEpoch: 0,
      };
      instrument(bot);
      iso?.add(i, name, client, () => bot.cellKey, playerId);
      bots[i] = bot; // by index, not push: joins run in parallel batches
      watchClose(bot, client);
      return welcomeMs;
    };

    // Join cost with N already in the cell, split into its two very different halves:
    // `welcome` is dominated by argon2id registration (CPU, not fan-out), `firstBatch` is
    // the server actually wiring the newcomer into the running broadcast — that second
    // number is the one that should degrade with crowding. Briefly makes the cell N+1.
    const joinProbe = async (n: number): Promise<{ welcomeMs: number; firstBatchMs: number }> => {
      const t = Date.now();
      const client = await TestClient.connect(port);
      await client.joinAsNew(`probe${n}x${Date.now()}`, undefined, CONTENT_MANIFEST);
      const welcomeMs = Date.now() - t;
      // Anchored like the fleet: a probe posed at the world origin inside a retail cell is
      // culled by distance, so it would wait out the full timeout for a first batch that
      // was never going to arrive and report the join as slow rather than as mislocated.
      const h0 = botHome(0);
      const probeAt = ONECELL ? CELL_ORIGIN : h0.keys ? spreadPos(keyAt(h0.keys, h0.cell), 0) : { x: 0, y: 0 };
      client.sendCellChange(keyAt(h0.keys, h0.cell), probeAt.x, probeAt.y, 0);
      let firstBatchMs = NaN;
      try {
        await client.waitBatch(() => true, 15_000);
        firstBatchMs = Date.now() - t;
      } catch (err) {
        failures.push(`join probe at N=${n} never received a PlayerMoveBatch: ${String(err)}`);
      }
      client.ws.close();
      return { welcomeMs, firstBatchMs };
    };

    // --- quest turn (--quests) ------------------------------------------------------------
    // Talk to the cell's NPC the way a client does: lock, write only this character's own
    // progression while holding it, release. A refused lock (another bot is talking to the
    // same NPC) is the normal contended case: the bot tries again on its next turn.
    let questCursor = 0;
    let isoCursor = 0;
    const questStats = { granted: 0, refused: 0, timeouts: 0, cycles: 0 };
    const questTurn = async (b: Bot): Promise<void> => {
      const q = b.quest!;
      const cellKey = b.cellKey;
      b.client.sendEvent('DialogueLock', { ref: QUEST_NPC_REF, cellKey, want: true });
      const res = await b.client.waitEvent('DialogueLockResult', (v) => (v as { granted?: boolean }).granted !== undefined, 5_000)
        .catch(() => undefined);
      if (!res) { questStats.timeouts++; return; }
      if ((res.value as { granted: boolean }).granted !== true) { questStats.refused++; return; }
      questStats.granted++;
      for (const s of q.stages) b.client.sendEvent('JournalEntry', { questId: q.questId, index: s });
      // Stale: the character's own log is monotonic, so this must change nothing.
      b.client.sendEvent('JournalEntry', { questId: q.questId, index: q.stages[0]! });
      b.client.sendEvent('GlobalVarUpdate', { name: q.globalName, value: q.globalValue });
      b.client.sendEvent('MemberVarUpdate', { ref: QUEST_NPC_REF, name: SOAK_MEMBER_VAR, value: q.memberValue, cellKey });
      b.client.sendEvent('DialogueLock', { ref: QUEST_NPC_REF, cellKey, want: false });
      await b.client.waitEvent('DialogueLockResult', (v) => (v as { granted?: boolean }).granted === false, 5_000).catch(() => undefined);
      // One quest cell per bot: the read-back re-enters the cell it last wrote in.
      b.questCell = cellKey;
      b.questDone = true;
      questStats.cycles++;
    };

    // --- traffic driver ------------------------------------------------------------------
    const drive = async (ms: number, pings: number[]): Promise<void> => {
      const stop = Date.now() + ms;
      let lastSample = 0;
      while (Date.now() < stop) {
        tick++;
        const now = Date.now();

        for (const b of bots) {
          if (!b || b.disconnected) continue;
          // Movement: a slow circuit inside the bot's cell, at the real client's rate.
          b.x += Math.cos(tick / 20) * 12;
          b.y += Math.sin(tick / 20) * 12;
          b.client.sendMove({ x: b.x, y: b.y, z: 512, yaw: (tick * 400) % 65535, flags: 1, animVel: 128 });
        }

        // The cell's actor-authority holder simulating its NPCs. bots[0] claimed the cell
        // first, so it is the holder; the sequence number rides in pose.x so receivers can
        // be checked for LOSS and for AGREEMENT, not merely for "some traffic arrived".
        if (ONECELL && !actorPaused && holderEpoch !== undefined) {
          const holder = bots[0];
          if (holder && !holder.disconnected) {
            actorSeq++;
            const entries: ActorEntry[] = ACTOR_REFS.map((ref, i) => ({
              ref,
              pose: { x: actorSeq, y: i * 100, z: 512, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0 },
            }));
            holder.client.sendActorMoveBatch(holderEpoch, entries);
          }
        }

        // Periodic non-movement traffic: chat (fan-out), cell hops (authority churn),
        // and container ops (the transactional path) — the mix a real session produces.
        if (tick % (MOVE_HZ * 5) === 0) {
          const b = bots[tick % bots.length];
          if (b && !b.disconnected) {
            b.client.sendEvent('ChatSend', { text: `soak tick ${tick}` });
            chatsSent++;
          }
        }
        // Cell hops are suppressed in --onecell: the point of the mode is that nobody
        // leaves, and a hop would hand authority off mid-measurement.
        if (!ONECELL && tick % (MOVE_HZ * 11) === 0) {
          // Authority thrash: a bot ping-pongs between cells, forcing claim/handoff churn.
          const b = bots[(tick / (MOVE_HZ * 11)) % bots.length];
          // OT3-699: a one-cell --groups town has nowhere to hop to (a same-cell jump is not a hop).
          if (b && !b.disconnected && !(GROUPS.length && cellCount(b.keys) < 2)) {
            b.cell = (b.cell + 1) % cellCount(b.keys);
            b.cellKey = keyAt(b.keys, b.cell);
            if (b.keys) { const p = spreadPos(b.cellKey, b.playerId); b.x = p.x; b.y = p.y; } else b.x = b.cell * 8192;
            b.client.sendCellChange(b.cellKey, b.x, b.y, 512);
          }
        }
        // DROP, THEN PICK UP (backlog 87): the spawn is acked with a net id, and the take of
        // that id runs the reach check + placed-object path a real pickup takes.
        if (tick % (MOVE_HZ * 7) === 0) {
          const b = bots[(tick * 3) % bots.length];
          if (b && !b.disconnected) {
            const drop = dropOp(tick, b.cellKey, b.x, b.y, 512);
            b.client.sendEvent(drop.name, drop.body);
            b.client.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tick, 5_000)
              .then((ack) => {
                const pick = pickOp(tick, b.cellKey, (ack.value as { netId: number }).netId);
                if (!b.disconnected) b.client.sendEvent(pick.name, pick.body);
              })
              .catch(() => {}); // a missed ack is what the shed/drop counters are for
          }
        }
        // THE CHEST (backlog 87): open (first opener rolls the loot), take one, put one —
        // the transactional container path, contended across bots in the same cell.
        if (tick % (MOVE_HZ * 8) === 0) {
          const b = bots[(tick * 13) % bots.length];
          if (b && !b.disconnected) {
            for (const m of containerCycle(tick, b.cellKey)) b.client.sendEvent(m.name, m.body);
          }
        }

        // M5-M7 families. Stability under load is not enough for these: they carry
        // ARBITRATED state (journal is monotonic-max, records get server-issued ids), so the
        // soak also checks those invariants hold while everything else is thrashing.
        if (tick % (MOVE_HZ * 9) === 0) {
          // Combat: hit a random OTHER player. With [rules] pvp default false these are
          // dropped by the pvp plugin — which is itself worth hammering (the drop path runs
          // on every hit), and the victim must never take damage state from it.
          const atk = bots[tick % bots.length];
          const vic = bots[(tick + 3) % bots.length];
          if (atk && vic && !atk.disconnected && !vic.disconnected && atk !== vic && atk.cell === vic.cell) {
            atk.client.sendEvent('CombatHit', {
              target: { playerId: vic.playerId },
              damage: { health: 5 }, strength: 1, sourceType: 'melee', successful: true,
            });
          }
        }
        if (tick % (MOVE_HZ * 13) === 0) {
          // Journal: every bot pushes the SAME quest, racing the monotonic-max arbitration.
          journalStage++;
          const b = bots[(tick * 7) % bots.length];
          if (b && !b.disconnected) {
            b.client.sendEvent('JournalEntry', { questId: 'soak_quest', index: journalStage });
            // Also push a deliberately STALE index: it must never move the shared stage back.
            b.client.sendEvent('JournalEntry', { questId: 'soak_quest', index: 1 });
          }
        }
        if (tick % (MOVE_HZ * 17) === 0) {
          const b = bots[(tick * 11) % bots.length];
          if (b && !b.disconnected) {
            recordsRequested++;
            b.client.sendEvent('RecordCreate', {
              tempId: recordsRequested,
              kind: 'potion',
              data: { name: `soak potion ${recordsRequested}`, weight: 0.5 },
            });
          }
        }
        if (tick % (MOVE_HZ * 23) === 0) {
          // Resting advances the clock for EVERYONE — contended by design here.
          const b = bots[(tick * 5) % bots.length];
          if (b && !b.disconnected) b.client.sendEvent('WorldTimeRequest', { advanceHours: 1, reason: 'rest' });
        }

        // --quests: one bot every 3 ticks (5/s) runs its own conversation. Not awaited: the
        // lock round trip must not stall the 15 Hz movement of everyone else.
        if (QUESTS && tick % 3 === 0 && bots.length) {
          const b = bots[questCursor++ % bots.length];
          if (b && !b.disconnected && !b.questBusy) {
            b.questBusy = true;
            void questTurn(b).finally(() => { b.questBusy = false; });
          }
        }

        // --isolation: one bot every 3 ticks (offset from --quests) takes its quest turn.
        if (iso && tick % 3 === 1 && bots.length) {
          const b = bots[isoCursor++ % bots.length];
          if (b && !b.disconnected) void iso.turn(b.index);
        }

        // --- metrics -------------------------------------------------------------------
        if (now - lastSample >= SAMPLE_MS) {
          lastSample = now;
          const probe = bots.find((b) => !b.disconnected);
          let latency = NaN;
          if (probe) {
            const sent = Date.now();
            probe.client.sendJson({ t: 'SessionPing', clientTime: sent });
            try {
              await probe.client.waitJson('SessionPong', 5000);
              latency = Date.now() - sent;
              pings.push(latency);
            } catch {
              failures.push(`ping timed out at ${Math.round((now - t0) / 1000)}s with ${bots.length} bots`);
            }
          }
          const rss = rssMb(serverPid);
          samples.push({ t: now - t0, rss, latency });
          // OT3-699: not awaited -- the scrape and the docker exec must not stall the 15 Hz loop.
          if (ATTACH && SCRAPE_TOKEN_ARG) void sampleTimeline(now - t0);
          const alive = bots.filter((b) => !b.disconnected).length;
          console.log(
            `[soak] t=${String(Math.round((now - t0) / 1000)).padStart(4)}s alive=${alive}/${bots.length} ` +
            `rss=${rss.toFixed(0)}MB ping=${latency}ms`,
          );
          trimInboxes(bots);
        }

        await sleep(1000 / MOVE_HZ);
      }
    };

    // --- ramp ----------------------------------------------------------------------------
    for (const target of STEPS) {
      const growJoins: number[] = [];
      // Batched (--join-batch): bot i is still bot i, wherever its join lands in time.
      growJoins.push(...await inBatches(target, JOIN_BATCH, joinBot, bots.length));
      if (Number.isNaN(rssStart)) rssStart = rssMb(serverPid);

      // Authority: bots[0] entered the cell first, so it holds it. READ the epoch off the
      // grant rather than assuming one — a wrong epoch makes every ActorMoveBatch a silent
      // server-side drop, which would masquerade as 100% packet loss.
      // In --attach the cell is already held by whoever got there first (a real browser
      // client in s42), so the bots are pure load and pure receivers: no synthetic actor
      // stream, no holder-side assertions. Standalone, bots[0] entered first and MUST hold.
      // WHO HOLDS THE CELL IS ASKED, NOT ASSUMED (backlog 492). This used to wait for
      // bots[0]'s own ActorAuthorityGrant, on the rule that whoever entered first holds --
      // true until peer-everywhere, where the server's own simulating peer holds every
      // occupied cell and no player is ever granted one. The mode then died on a 15 s
      // 'timeout waiting for event ActorAuthorityGrant' that named nothing. Both worlds are
      // legitimate: a bot holder streams synthetic actors and is asserted against; a peer
      // holder makes every bot a receiver, exactly as --attach already does.
      if (ONECELL && !ATTACH && holderEpoch === undefined) {
        const info = await bots[0]!.client.waitEvent('ActorAuthorityInfo', () => true, 15_000)
          .catch(() => undefined);
        const holderId = info && (info.value as { holderId?: number }).holderId;
        const epoch = info && Number((info.value as { epoch?: number }).epoch);
        if (!info || !Number.isInteger(epoch)) {
          throw new Error(`no ActorAuthorityInfo for ${ONE_CELL_KEY} in 15 s: nobody holds the cell. `
            + "With [simPeer] enabled the server's peer holds it; without one, run the spread soak "
            + '(--bots 24 --cells 6) instead, which needs no holder.');
        }
        if (holderId === bots[0]!.playerId) {
          holderEpoch = epoch as number;
          console.log(`[soak] holder=${bots[0]!.name} pid=${bots[0]!.playerId} cell=${ONE_CELL_KEY} epoch=${holderEpoch}`);
        } else {
          peerHeld = true;
          console.log(`[soak] the cell is held by the server's own peer (holderId=${String(holderId)}, epoch=${epoch}): `
            + 'the bots are receivers -- no synthetic actor stream, no holder-side assertions (backlog 492)');
        }
      }
      if (ONECELL && !ATTACH && !peerHeld) {
        // Every non-holder must be TOLD who the holder is. Without this the divergence
        // check below could pass on a cell nobody was ever wired into. Awaited, not
        // sampled: the Info chases the bot's PlayerCellChange through the op queue and is
        // routinely a few hundred ms behind the join.
        for (const b of bots.slice(1)) {
          if (authVerified.has(b.name)) continue;
          const info = await b.client.waitEvent('ActorAuthorityInfo', () => true, 15_000)
            .catch((e: unknown) => { failures.push(`${b.name} never received ActorAuthorityInfo for ${ONE_CELL_KEY}: ${String(e)}`); return undefined; });
          if (!info) continue;
          const holderId = (info.value as { holderId?: number }).holderId;
          if (holderId !== bots[0]!.playerId) failures.push(`${b.name} thinks holder is ${holderId}, expected ${bots[0]!.playerId}`);
          authVerified.add(b.name);
        }
        if (bots[0]!.client.inbox.events.some((e) => e.name === 'ActorAuthorityRevoke')) {
          failures.push('holder was revoked mid-ramp — the step measurements below are not attributable');
        }
      }

      // Settle first: the join burst (argon2 + force-include batches) is not steady state.
      actorPaused = false;
      const stepPings: number[] = [];
      await drive(SETTLE_MS, stepPings);

      // --- measurement window ---
      const winT0 = Date.now();
      const cpu0 = procStat(serverPid);
      // The harness runs 32 clients in ONE event loop. If it saturates, its own backpressure
      // shows up as server latency — so its CPU is reported alongside, and any capacity
      // number taken while this is pegged is the HARNESS's limit, not the server's.
      const botCpu0 = procStat(process.pid);
      const m0 = ATTACH && !SCRAPE_TOKEN_ARG ? null : await scrapeMetrics(port);
      const c0 = containerStat();
      const base = bots.map((b) => ({ rxBytes: b.rxBytes, rxFrames: b.rxFrames, pb: b.rxPlayerBatches, pe: b.rxPlayerEntries, ab: b.rxActorBatches }));
      for (const b of bots) { b.seqsSeen.clear(); b.sendersSeen.clear(); }
      const leaveView0 = bots.map((b) => b.client.inbox.events.filter((e) => e.name === 'PlayerLeaveView').length);
      const seqStart = actorSeq;
      const holdMs = Math.max(0, STEP_MINUTES * 60_000 - SETTLE_MS);

      // Join probe ~60% into the window, so N bots are fully in steady state around it.
      let probeResult: { welcomeMs: number; firstBatchMs: number } = { welcomeMs: NaN, firstBatchMs: NaN };
      const probeTimer = !JOIN_PROBE ? undefined : setTimeout(() => {
        void joinProbe(target)
          .then((r) => { probeResult = r; })
          // A probe that cannot even connect IS the finding at this N — record it, never drop it.
          .catch((e: unknown) => failures.push(`join probe at N=${target} failed: ${String(e)}`));
      }, holdMs * 0.6);
      probeTimer?.unref?.();
      inWindow = true;
      await drive(holdMs, stepPings);
      inWindow = false;
      clearTimeout(probeTimer);

      const dt = (Date.now() - winT0) / 1000;
      const cpu1 = procStat(serverPid);
      const botCpu1 = procStat(process.pid);
      const m1 = ATTACH && !SCRAPE_TOKEN_ARG ? null : await scrapeMetrics(port);
      const c1 = containerStat();
      const rssEndStep = cpu1.rssMb;
      const cpuPct = ((cpu1.cpuSec - cpu0.cpuSec) / dt) * 100;
      const perBotBps = bots.map((b, i) => (b.rxBytes - base[i]!.rxBytes) / dt);
      const playerBatchHz = bots.map((b, i) => (b.rxPlayerBatches - base[i]!.pb) / dt);
      const playerEntryHz = bots.map((b, i) => (b.rxPlayerEntries - base[i]!.pe) / dt);
      const actorBatchHz = bots.slice(1).map((b, i) => (b.rxActorBatches - base[i + 1]!.ab) / dt);
      // Visible peers per client: the direct read-out of culling. In cluster layout this
      // must stay at N-1 (the radius never bites); in spread it should fall well below.
      const visiblePeers = bots.map((b) => b.sendersSeen.size);
      const groups: StepRow['groups'] = MIXED || GROUPS.length ? {} : undefined;
      if (groups) {
        for (const g of [...new Set(bots.map((b) => b.group))].sort()) {
          const idx = bots.map((b, i) => (b.group === g ? i : -1)).filter((i) => i >= 0);
          const m = (xs: number[]) => (xs.length ? xs.reduce((a, c) => a + c, 0) / xs.length : NaN);
          groups[g] = {
            n: idx.length,
            rxKbMean: m(idx.map((i) => perBotBps[i]!)) / 1024,
            rxKbMax: Math.max(...idx.map((i) => perBotBps[i]!)) / 1024,
            playerEntryHz: m(idx.map((i) => playerEntryHz[i]!)),
            visPeersMean: m(idx.map((i) => visiblePeers[i]!)),
          };
        }
      }
      const leaveViews = bots.reduce((acc, b, i) => acc + (b.client.inbox.events.filter((e) => e.name === 'PlayerLeaveView').length - leaveView0[i]!), 0);

      // --- movement check (OT3-699): is every bot still in the world and moving? 5 s more of
      // traffic, then: whose poses reached another bot (only judgeable for a bot that shares its
      // cell with another live one), and who /status lists in a cell.
      for (const b of bots) b.sendersSeen.clear();
      await drive(5_000, stepPings);
      const liveBots = bots.filter((b) => !b.disconnected);
      const seenIds = new Set<number>();
      for (const b of liveBots) for (const id of b.sendersSeen) seenIds.add(id);
      const cellPop = new Map<string, number>();
      for (const b of liveBots) cellPop.set(b.cellKey, (cellPop.get(b.cellKey) ?? 0) + 1);
      const observableBots = liveBots.filter((b) => (cellPop.get(b.cellKey) ?? 0) > 1);
      const seenMoving = observableBots.filter((b) => seenIds.has(b.playerId)).length;
      let inWorld = NaN;
      try {
        const st = await (await fetch(`http://127.0.0.1:${port}/status`)).json() as { players: { id: number; cellKey: string | null }[] };
        const ids = new Set(st.players.filter((p) => p.cellKey).map((p) => p.id));
        inWorld = liveBots.filter((b) => ids.has(b.playerId)).length;
      } catch { /* NaN: not judged */ }
      const winLoop = timeline.filter((x) => x.win && x.s * 1000 >= winT0 - t0 - 1000 && Number.isFinite(x.loopP99Ms)).map((x) => x.loopP99Ms);

      // --- quiesce, then CORRECTNESS ---
      actorPaused = true;
      // LOD strides actor batches by distance (worldstate: `(batchNo + p.id) % st`), so a
      // far-tier peer legitimately receives only every 15th frame. Comparing final state
      // straight after the last broadcast would score that lag as DIVERGENCE and blame the
      // relay for the feature working. Re-send the SAME final pose enough consecutive times
      // that every stride is guaranteed a hit, then require exact agreement — which stays a
      // real delivery+agreement assertion, not a softened one.
      for (let i = 0; i < ACTOR_FLUSH_FRAMES; i++) {
        const holder = bots[0];
        if (ONECELL && !ATTACH && holderEpoch !== undefined && holder && !holder.disconnected) {
          holder.client.sendActorMoveBatch(holderEpoch, ACTOR_REFS.map((ref, k) => ({
            ref, pose: { x: actorSeq, y: k * 100, z: 512, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0 },
          })));
        }
        await sleep(66);
      }
      await sleep(2000); // drain anything still in flight before declaring divergence

      // Every non-holder must hold EXACTLY the state the holder last broadcast: all
      // ACTOR_COUNT refs, at the final sequence. "Positions are close" is not a check —
      // a bot that received nothing would trivially satisfy it against its own empty map,
      // which is precisely how a convergence test in this repo once passed with zero
      // puppets attached. Missing refs and stale sequences both count as divergence.
      const expected = new Map(ACTOR_REFS.map((r, i) => [refKey(r), { x: actorSeq, y: i * 100, z: 512 }]));
      const sent = actorSeq - seqStart;
      let divergent = 0;
      let silent = 0;
      let worstLag = 0;
      let missingRefs = 0;
      const dropPcts: number[] = [];
      for (const b of bots.slice(1)) {
        if (b.disconnected) continue;
        if (b.rxActorBatches === 0) { silent++; divergent++; continue; }
        const got = [...b.seqsSeen].filter((s) => s > seqStart).length;
        dropPcts.push(sent > 0 ? Math.max(0, 1 - got / sent) * 100 : 0);
        let bad = false;
        for (const [k, e] of expected) {
          const a = b.actors.get(k);
          if (!a) { bad = true; missingRefs++; continue; }
          const lag = Math.max(Math.abs(a.x - e.x), Math.abs(a.y - e.y), Math.abs(a.z - e.z));
          if (lag > 0) bad = true;
          if (lag > worstLag) worstLag = lag;
        }
        if (bad) divergent++;
      }
      // Was there an actor stream to measure at all? In spread mode nobody claims a cell
      // holder, so no ActorMoveBatch is ever sent and every bot trivially counts as silent
      // and divergent — the run then printed "divergent=23" beside "PASS", which is worse
      // than printing nothing: a number that alarming and that wrong teaches an operator to
      // ignore the column that actually matters in one-cell runs.
      // Under --attach the actor stream is the REAL peer's (or a browser holder's), whose refs
      // and poses are not the synthetic ACTOR_REFS sequence, so agreement cannot be scored and
      // every bot read as "divergent". Measured only for the fleet's own synthetic stream.
      const actorMeasured = !ATTACH && (sent > 0 || bots.slice(1).some((b) => b.rxActorBatches > 0));
      if (ONECELL && !ATTACH && !peerHeld) {
        // The relay excludes the sender: an echo back to the holder would double every
        // client's actor cost and is worth failing on, not just noting.
        if (bots[0]!.rxActorBatches > 0) failures.push(`holder received ${bots[0]!.rxActorBatches} of its own ActorMoveBatch frames (relay echo)`);
        if (silent) failures.push(`N=${target}: ${silent} bot(s) received ZERO ActorMoveBatch frames`);
        if (missingRefs) failures.push(`N=${target}: ${missingRefs} actor ref(s) missing entirely from non-holder state`);
        if (divergent) failures.push(`N=${target}: ${divergent}/${target - 1} non-holders diverged from the holder (worst lag ${worstLag} broadcasts)`);
      }
      actorPaused = false;

      const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
      const row: StepRow = {
        n: target,
        alive: bots.filter((b) => !b.disconnected).length,
        rssMb: rssEndStep,
        cpuPct,
        botCpuPct: ((botCpu1.cpuSec - botCpu0.cpuSec) / dt) * 100,
        layout: LAYOUT,
        visPeersMean: mean(visiblePeers),
        visPeersMax: Math.max(...visiblePeers),
        leaveViews,
        moveShed: m1 && m0 ? m1['move_shed']! - m0['move_shed']! : NaN,
        actorShed: m1 && m0 ? m1['actor_shed']! - m0['actor_shed']! : NaN,
        bpDropped: m1 && m0 ? (m1['bp_move']! - m0['bp_move']!) + (m1['bp_actor']! - m0['bp_actor']!) : NaN,
        bufferedKb: m1 ? m1['buffered']! / 1024 : NaN,
        rxKbMean: mean(perBotBps) / 1024,
        rxKbMax: Math.max(...perBotBps) / 1024,
        aggKbSec: perBotBps.reduce((a, b) => a + b, 0) / 1024,
        playerBatchHz: mean(playerBatchHz),
        playerEntryHz: mean(playerEntryHz),
        actorBatchHz: mean(actorBatchHz),
        actorSentHz: sent / dt,
        actorDropPct: actorMeasured ? mean(dropPcts) : null,
        growJoinMs: mean(growJoins),
        probeWelcomeMs: probeResult.welcomeMs,
        probeFirstBatchMs: probeResult.firstBatchMs,
        pingMean: mean(stepPings),
        pingMax: stepPings.length ? Math.max(...stepPings) : NaN,
        divergent: actorMeasured ? divergent : null,
        worstLag: actorMeasured ? worstLag : null,
        peerFrameP99: m1 ? m1['peer_frame_p99']! : NaN,
        peerSimReal: m1 ? m1['peer_sim_real']! : NaN,
        peerHeldCells: m1 ? m1['peer_held']! : NaN,
        peerActors: m1 ? m1['peer_actors']! : NaN,
        // The worst of the window's 10-s samples and the end scrape (OT3-699: the samples reset it).
        loopP99Ms: m1 ? Math.max(m1['loop_p99']! * 1000, ...winLoop) : NaN,
        loopP99MaxMs: m1 ? Math.max(m1['loop_p99']! * 1000, ...winLoop) : (winLoop.length ? Math.max(...winLoop) : NaN),
        bytesOutPerSession: m1 && m0 && m1['sessions']! > 0 ? (m1['bytes_out']! - m0['bytes_out']!) / dt / m1['sessions']! : NaN,
        relayChecksHz: m1 && m0 ? (m1['relay_checks']! - m0['relay_checks']!) / dt : NaN,
        opQueueDepth: m1 ? m1['op_queue']! : NaN,
        peerRssMb: c1 ? c1.peerRssMb : NaN,
        peerCpuPct: c1 && c0 ? ((c1.peerCpuSec - c0.peerCpuSec) / dt) * 100 : NaN,
        nodeRssMb: c1 ? c1.nodeRssMb : NaN,
        nodeCpuPct: c1 && c0 ? ((c1.nodeCpuSec - c0.nodeCpuSec) / dt) * 100 : NaN,
        ...(groups ? { groups } : {}),
        inWorld, observable: observableBots.length, seenMoving,
        ...(ADMIT_RETRY ? { admit: {
          refusals: admit.refusals, botsRefused: admit.refused.size, stillQueued: queuedNow(),
          longestWaitS: Math.round(Math.max(0, ...admit.waitsMs, ...bots.filter((b) => b.queuedSince !== undefined).map((b) => Date.now() - b.queuedSince!)) / 1000),
        } } : {}),
      };
      console.log(`[move] N=${row.n} alive=${row.alive} inWorld=${String(inWorld)} seenMoving=${seenMoving}/${observableBots.length} (bots sharing a cell)`
        + (row.admit ? ` | admit: refusals=${row.admit.refusals} botsRefused=${row.admit.botsRefused} stillQueued=${row.admit.stillQueued} longestWait=${row.admit.longestWaitS}s` : ''));
      for (const [g, v] of Object.entries(groups ?? {})) {
        console.log(`[group] N=${row.n} ${g}: bots=${v.n} rx/client=${v.rxKbMean.toFixed(1)}KB/s (max ${v.rxKbMax.toFixed(1)}) `
          + `poses=${v.playerEntryHz.toFixed(1)}/s vis=${v.visPeersMean.toFixed(1)}`);
      }
      if (QUESTS) {
        console.log(`[quests] N=${row.n} locks granted=${questStats.granted} refused=${questStats.refused} timeouts=${questStats.timeouts} `
          + `cycles=${questStats.cycles} bots done=${bots.filter((b) => b.questDone).length}/${bots.length}`);
      }
      if (m1 || c1) {
        console.log(
          `[peer] N=${row.n} frameP99=${row.peerFrameP99.toFixed(1)}ms simReal=${row.peerSimReal.toFixed(3)} held=${row.peerHeldCells} ` +
          `actors=${row.peerActors} peerRss=${row.peerRssMb.toFixed(0)}MB peerCpu=${row.peerCpuPct.toFixed(0)}% ` +
          `nodeRss=${row.nodeRssMb.toFixed(0)}MB nodeCpu=${row.nodeCpuPct.toFixed(0)}% loopP99=${row.loopP99Ms.toFixed(1)}ms ` +
          `out/session=${(row.bytesOutPerSession / 1024).toFixed(1)}KB/s relayChecks=${row.relayChecksHz.toFixed(0)}/s opQueue=${row.opQueueDepth}`,
        );
      }
      if (JSON_OUT) {
        appendFileSync(JSON_OUT, JSON.stringify({ t: new Date().toISOString(), cellKeys: CELL_KEYS.length, onecell: ONECELL, mixed: MIXED || undefined, quests: QUESTS || undefined, ...row }) + '\n');
      }
      rows.push(row);
      console.log(
        `[step] N=${row.n} alive=${row.alive} rss=${row.rssMb.toFixed(0)}MB cpu=${row.cpuPct.toFixed(0)}% botcpu=${row.botCpuPct.toFixed(0)}% ` +
        `rx/client=${row.rxKbMean.toFixed(1)}KB/s (max ${row.rxKbMax.toFixed(1)}) agg=${row.aggKbSec.toFixed(0)}KB/s ` +
        `pmb=${row.playerBatchHz.toFixed(1)}/s entries=${row.playerEntryHz.toFixed(1)}/s ` +
        `amb=${row.actorBatchHz.toFixed(1)}/s of ${row.actorSentHz.toFixed(1)} sent ` +
        `(undelivered ${row.actorDropPct === null ? 'n/a' : row.actorDropPct.toFixed(2) + '%'}) ` +
        `vis=${row.visPeersMean.toFixed(1)}/${row.n - 1} leaveView=${row.leaveViews} ` +
        `join=${row.probeWelcomeMs.toFixed(0)}ms/+batch ${row.probeFirstBatchMs.toFixed(0)}ms ` +
        `ping=${row.pingMean.toFixed(0)}/${row.pingMax}ms shed=${row.moveShed}/${row.actorShed} bp=${row.bpDropped} ` +
        `buf=${row.bufferedKb.toFixed(1)}KB ` +
        `divergent=${row.divergent === null ? 'n/a (no actor stream)' : row.divergent} ` +
        `worstLag=${row.worstLag === null ? 'n/a' : row.worstLag}`,
      );
    }

    // --- PUBLIC-LAUNCH GATE (plan Phase 2.4) -------------------------------------------
    // The public realm concentrates players in towns by design, and cell authority is a
    // CLIENT. Before public opens, one crowded cell must hold these lines — not "look
    // roughly fine", which is how TES3MP #701 (broken combat gamestate for non-authority
    // clients under crowding) went unnoticed for years. Thresholds are per-step, so a
    // ramp reports the N at which the world stops being playable rather than a verdict.
    //
    // Run: npm run soak -- --ramp --onecell --steps 8,16,24,32
    // Override for a bigger box with GATE_* env; the defaults are what a 2-vCPU tier
    // must sustain.
    if (RAMP) {
      const maxUndeliv = Number(process.env.GATE_UNDELIVERED_PCT ?? 2);
      const maxPing = Number(process.env.GATE_PING_MS ?? 250);
      const maxJoin = Number(process.env.GATE_JOIN_MS ?? 5000);
      const maxRxKb = Number(process.env.GATE_RX_KB ?? 120);
      let lastGood = 0;
      for (const r of rows) {
        const bad: string[] = [];
        // Correctness first: a client that is not receiving the actor stream is watching
        // a different fight from everyone else, which is the #701 failure exactly.
        if (r.actorDropPct !== null && r.actorDropPct > maxUndeliv) bad.push(`undelivered ${r.actorDropPct.toFixed(1)}% > ${maxUndeliv}%`);
        if (r.divergent !== null && r.divergent > 0) bad.push(`${r.divergent} divergent actor position(s)`);
        if (r.alive < r.n) bad.push(`${r.n - r.alive} client(s) dropped`);
        // Then playability.
        if (Number.isFinite(r.pingMax) && r.pingMax > maxPing) bad.push(`ping max ${r.pingMax}ms > ${maxPing}ms`);
        if (r.probeWelcomeMs > maxJoin) bad.push(`join ${r.probeWelcomeMs.toFixed(0)}ms > ${maxJoin}ms`);
        if (r.rxKbMax > maxRxKb) bad.push(`per-client ${r.rxKbMax.toFixed(0)}KB/s > ${maxRxKb}KB/s`);
        if (bad.length === 0) lastGood = r.n;
        else console.log(`[gate] N=${r.n} FAILS: ${bad.join('; ')}`);
      }
      console.log(`[gate] highest N meeting the public-launch bar in ONE cell: ${lastGood}`);
      // The gate is a measurement, not a build break: a workstation ramp that thrashes at
      // 32 says nothing about the deploy tier. It fails the run only when even the FIRST
      // step cannot hold the line, which is a real regression wherever it is measured.
      if (lastGood === 0 && rows.length > 0) {
        failures.push(`crowded-cell gate: even N=${rows[0]!.n} misses the public-launch bar`);
      }
    }

    console.log(`\n[soak] ramp table (layout=${LAYOUT})`);
    console.log('  N | alive | vis peers | RSS MB | CPU % | bot CPU % | rx KB/s/client | agg KB/s | PMB/s | poses/s | AMB/s | undeliv % | join ms | +1st batch | ping ms | move shed | actor shed | bp drop | buf KB | divergent | worst lag');
    for (const r of rows) {
      console.log(
        `  ${String(r.n).padStart(2)} | ${String(r.alive).padStart(5)} | ${r.visPeersMean.toFixed(1).padStart(9)} | ${r.rssMb.toFixed(0).padStart(6)} | ${r.cpuPct.toFixed(0).padStart(5)} | ${r.botCpuPct.toFixed(0).padStart(9)} | ` +
        `${r.rxKbMean.toFixed(1).padStart(14)} | ${r.aggKbSec.toFixed(0).padStart(8)} | ${r.playerBatchHz.toFixed(1).padStart(5)} | ` +
        `${r.playerEntryHz.toFixed(1).padStart(7)} | ${r.actorBatchHz.toFixed(1).padStart(5)} | ${(r.actorDropPct === null ? '-' : r.actorDropPct.toFixed(2)).padStart(6)} | ` +
        `${r.probeWelcomeMs.toFixed(0).padStart(7)} | ${r.probeFirstBatchMs.toFixed(0).padStart(10)} | ${r.pingMean.toFixed(0).padStart(7)} | ` +
        `${String(r.moveShed).padStart(9)} | ${String(r.actorShed).padStart(10)} | ${String(r.bpDropped).padStart(7)} | ` +
        `${r.bufferedKb.toFixed(1).padStart(6)} | ` +
        `${String(r.divergent ?? '-').padStart(9)} | ${String(r.worstLag ?? '-').padStart(9)}`,
      );
    }

    // --- assertions --------------------------------------------------------------------
    const rssEnd = rssMb(serverPid);
    stopping = true; // OT3-699: a bot still in the admission queue now stays out
    const alive = bots.filter((b) => !b.disconnected).length;
    const queued = bots.filter((b) => b.disconnected && b.queuedSince !== undefined).length;
    if (alive + queued !== MAX_BOTS) failures.push(`${MAX_BOTS - alive - queued} bot(s) disconnected unexpectedly`);
    if (queued && QUEUE_OK) console.log(`[soak] ${queued} bot(s) still queued by SERVER_FULL at the end (--queue-ok: the verdict judges the queue)`);
    else if (queued) failures.push(`${queued} bot(s) still queued by SERVER_FULL (the admission valve or maxPlayers) at the end`);

    // Leak check: compare the second half's mean against the first half's. A healthy
    // server plateaus; steady growth across a multi-minute run is the signal we want.
    // Meaningless during a ramp — RSS is SUPPOSED to grow as the fleet quadruples — so the
    // ramp reports per-step RSS in the table instead and skips the leak gate.
    // --attach measures someone else's server: no pid, no RSS series, nothing to gate on.
    const half = RAMP || ATTACH ? 0 : Math.floor(samples.length / 2);
    if (half >= 2) {
      const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
      const first = mean(samples.slice(0, half).map((s) => s.rss));
      const second = mean(samples.slice(half).map((s) => s.rss));
      const growth = second - first;
      console.log(`[soak] RSS ${rssStart.toFixed(0)} -> ${rssEnd.toFixed(0)} MB (half-means ${first.toFixed(0)} -> ${second.toFixed(0)}, growth ${growth.toFixed(1)} MB)`);
      if (growth > 50) failures.push(`RSS grew ${growth.toFixed(1)}MB between run halves (possible leak)`);
    }
    if (!ATTACH && rssEnd > 384) failures.push(`RSS ${rssEnd.toFixed(0)}MB exceeds the compose mem_limit budget (384MB)`);

    const latencies = samples.map((s) => s.latency).filter((n) => !Number.isNaN(n));
    if (latencies.length) {
      const worst = Math.max(...latencies);
      console.log(`[soak] ping max=${worst}ms mean=${(latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(0)}ms`);
      if (worst > 2000) failures.push(`worst ping ${worst}ms — server stalled under load`);
    }

    const status = await (await fetch(`http://127.0.0.1:${port}/status`)).json() as { players: unknown[] };
    if (!ATTACH && status.players.length !== alive) {
      failures.push(`/status reports ${status.players.length} players but ${alive} bots are alive (session leak)`);
    }
    console.log(`[soak] chats sent=${chatsSent}, server reports ${status.players.length} players`);

    // --- correctness invariants, checked AFTER sustained concurrent load ----------------
    const probe = bots.find((b) => !b.disconnected);
    if (probe) {
      // Journal: interleaved advances and deliberately stale (index=1) writes from many
      // players must leave the shared stage at the max ever sent, never rewound.
      const seenStages = probe.client.inbox.events
        .filter((e) => e.name === 'JournalEntry')
        .map((e) => Number((e.value as { index?: number }).index ?? 0));
      if (seenStages.length) {
        const relayedMax = Math.max(...seenStages);
        let prev = 0;
        for (const s of seenStages) {
          if (s < prev) failures.push(`journal stage went BACKWARDS in the relay stream: ${prev} -> ${s}`);
          prev = Math.max(prev, s);
        }
        if (relayedMax > journalStage) failures.push(`journal relayed stage ${relayedMax} > max sent ${journalStage}`);
        console.log(`[soak] journal: ${seenStages.length} relays, max stage ${relayedMax}/${journalStage}, monotonic OK`);
      }
      // Records: every accepted RecordCreate must have produced exactly one unique id.
      const ids = probe.client.inbox.events
        .filter((e) => e.name === 'RecordCreateAck' || e.name === 'RecordsSync')
        .flatMap((e) => {
          const v = e.value as { recordNetId?: string; records?: { recordNetId?: string }[] };
          return v.recordNetId ? [v.recordNetId] : (v.records ?? []).map((r) => r.recordNetId ?? '');
        })
        .filter(Boolean);
      if (new Set(ids).size !== ids.length) failures.push(`duplicate recordNetId issued under load (${ids.length} ids, ${new Set(ids).size} unique)`);
      // PvP off (default): no player-targeted hit may ever be delivered.
      const leakedHits = bots.filter((b) => b.client.inbox.events.some((e) => e.name === 'CombatHit'));
      if (leakedHits.length) failures.push(`pvp is off but ${leakedHits.length} bot(s) received a CombatHit`);
      console.log(`[soak] records: ${new Set(ids).size} unique ids; pvp-off leak check clean`);
    }

    // --- QUEST ISOLATION (--quests) -----------------------------------------------------
    // Read back, through the protocol, what the server holds for each bot's OWN character:
    // a fresh login gets JournalSync + GlobalVarSync, and re-entering the quest cell gets
    // WorldCellState.memberVars with this character's NPC locals merged in. Done once at the
    // end of the run (a mid-run relogin would supersede the live session and read as a drop).
    if (QUESTS) {
      const plans = bots.map((b) => b.quest!);
      let leakCount = 0;
      let mismatchCount = 0;
      // Live relays first: soak quest state that reached a bot from another character.
      for (const b of bots) {
        for (const e of b.client.inbox.events) {
          const l = liveLeak(e.name, (e.value ?? {}) as Record<string, unknown>, b.quest!);
          if (l) { leakCount++; failures.push(`QUEST LEAK ${b.name}: ${l}`); }
        }
      }
      const done = bots.filter((b) => b.questDone && !b.disconnected);
      for (const b of done) { b.client.ws.close(); }
      await Promise.all(done.map((b) => b.client.closed.catch(() => {})));
      await sleep(500);
      const readers: TestClient[] = [];
      await inBatches(done.length, JOIN_BATCH, async (k) => {
        const b = done[k]!;
        try {
          const c = await TestClient.connect(port);
          readers.push(c);
          c.simulatesActors = false;
          c.hello(CONTENT_MANIFEST);
          await c.waitJson('SessionHelloOk');
          c.login(b.name, 'hunter22');
          await c.waitJson('SessionWelcome', 15_000);
          c.sendJson({ t: 'SessionReady' });
          const js = await c.waitEvent('JournalSync', () => true, 10_000);
          const gs = await c.waitEvent('GlobalVarSync', () => true, 3_000).catch(() => undefined);
          const cellKey = b.questCell!;
          const at = spreadPosOrOrigin(cellKey, b.index);
          c.sendCellChange(cellKey, at.x, at.y, 0);
          const ws = await c.waitEvent('WorldCellState', (v) => (v as { cellKey?: string }).cellKey === cellKey, 10_000);
          const mv = ((ws.value as { memberVars?: Record<string, Record<string, number>> }).memberVars ?? {})[QUEST_NPC_KEY];
          const rep = detectLeaks(b.index, plans, {
            journal: (js.value as { quests?: Record<string, number> }).quests ?? {},
            globals: ((gs?.value as { globals?: Record<string, number> } | undefined)?.globals) ?? {},
            member: mv?.[SOAK_MEMBER_VAR],
          });
          for (const l of rep.leaks) { leakCount++; failures.push(`QUEST LEAK ${b.name} (${b.quest!.questId} stage ${b.quest!.target}): ${l}`); }
          for (const m of rep.mismatches) { mismatchCount++; failures.push(`quest read-back ${b.name}: ${m}`); }
        } catch (e) {
          mismatchCount++;
          failures.push(`quest read-back ${b.name} failed: ${String(e)}`);
        }
      });
      for (const c of readers) { try { c.ws.close(); } catch {} }
      console.log(`[quests] isolation: ${done.length}/${bots.length} bots completed a conversation and were read back; `
        + `leaks=${leakCount} mismatches=${mismatchCount} (locks granted=${questStats.granted} refused=${questStats.refused})`);
      if (done.length === 0) failures.push('--quests: no bot completed a lock -> write -> release cycle, so nothing was checked');
    }

    // --- ISOLATION (--isolation) ---------------------------------------------------------
    // Last: it logs every bot out, reads the staff facts listing, and logs each back in.
    if (iso) {
      const r = await iso.finish(JOIN_BATCH);
      console.log(`[iso] ${r.bots} bots ${JSON.stringify(r.cohorts)}; turns=${r.actions.turns} journal=${r.actions.journal} globals=${r.actions.globals} `
        + `effects=${r.actions.effects} ${JSON.stringify(r.actions.kinds)}; checked live=${r.checks.liveEvents} snapshots=${r.checks.snapshots} admin=${r.checks.adminListings} `
        + `readbacks=${r.checks.readbacks} (own-lag ${r.checks.ownLag}); crossovers=${r.crossovers} persistence=${r.persistence}; metrics ${JSON.stringify(r.metrics)}`);
      for (const q of r.quests) console.log(`[iso] ${questLine(q)}`);
      for (const l of r.limits) console.log(`[iso] limit: ${l}`);
      for (const v of r.violations.slice(0, 50)) failures.push(`ISOLATION ${formatViolation(v)}`);
      if (r.violations.length > 50) failures.push(`ISOLATION ... and ${r.violations.length - 50} more violations (--json has them all)`);
      failures.push(...r.failures.map((f) => `ISOLATION ${f}`));
      if (JSON_OUT) {
        const { appendFileSync } = await import('node:fs');
        appendFileSync(JSON_OUT, JSON.stringify({ t: new Date().toISOString(), isolation: r }) + '\n');
      }
    }
  } finally {
    stopping = true;
    for (const c of redials) { try { c.ws.close(); } catch {} }
    for (const b of bots) { try { b.client.ws.close(); } catch {} }
    try { fakePeer?.ws.close(); } catch {}
    await sleep(500);
    server?.kill('SIGTERM');
    // A profiled server must be allowed to exit on its own or V8 never flushes the
    // .cpuprofile; unprofiled runs keep the old short leash.
    if (server && CPUPROF) {
      const exited = new Promise<void>((r) => server!.once('exit', () => r()));
      await Promise.race([exited, sleep(30_000)]);
    } else {
      await sleep(1500);
    }
    server?.kill('SIGKILL');
    if (dataDir) { try { rmSync(dataDir, { recursive: true, force: true }); } catch {} }
    if (isoTableDir && !ISO_TABLES) { try { rmSync(isoTableDir, { recursive: true, force: true }); } catch {} }
  }

  if (failures.length) {
    console.error(`\n[soak] FAIL (${failures.length}):`);
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log('\n[soak] PASS — no leaks, no drops, latency stable');
}

main().catch((e) => {
  console.error('[soak] ERROR', e);
  process.exit(1);
});
