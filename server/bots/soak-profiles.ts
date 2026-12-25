// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-308 / OT3-443 (package N13): the named soak profiles of bots/run-playtest-soak.sh, and the
// config.toml each step's server gets. Pure functions plus a small CLI the script calls, so the
// step lists, the thresholds and the config are unit-tested without docker or an engine
// (test/soak-profiles.test.ts).
//
//   tsx bots/soak-profiles.ts steps  --profile <name> [--capacity|--isolation] [--minutes N]
//                                    [--iso-bots N] [--iso-minutes N] [--iso-cellkeys K]
//        one line per step: name|kind|bots|soak.ts args
//   tsx bots/soak-profiles.ts config --token <t> [--base <config.toml>] [--osg-stats] [--profile <name>]
//        the step's config.toml on stdout; what was kept from --base (and what the profile sets) on stderr
//   tsx bots/soak-profiles.ts meta   --profile <name> [--gates k=v,...] [--base <config.toml>]
//        the profile.json bots/soak-verdict.ts reads (profile, config, thresholds)
//   tsx bots/soak-profiles.ts wants  --profile <name>      playtest | minimal (which config it runs with)
//   tsx bots/soak-profiles.ts list
//
// WHAT "WITH THE PLAYTEST CONFIG" MEANS. A soak fleet cannot use the playtest config.toml as it
// is: it signs in with passwords from one address, and the file ties the server to a public
// host, a proxy, an engine pin and OAuth clients. soakConfig() keeps the tables that decide how
// the game is simulated and checked ([rules], [sharing], [limits] without its network keys,
// [economy], [phases], [simPeer] without its paths, ...) and never copies the rest ([server],
// [login], [auth], [engine], [admin], [locker], [metrics], [notifications], [setup], [gateway],
// [dev], [mods]), so no client id, token or host name reaches the results directory. Then it
// sets what a fleet needs: harness auth, raised per-address caps, metrics with a per-run token.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parse, stringify } from 'smol-toml';
import { GATES, SCALE_GATES, parseGates, describeGates, describeScaleGates, type Gates, type ScaleGates } from './soak-verdict';

export interface SoakStep {
  name: string;
  kind: 'capacity' | 'isolation';
  bots: number;
  /** soak.ts arguments. No value holds a space or a `|` (the script splits on both). */
  args: string[];
}

export interface StepOptions {
  /** Which groups to run. Both by default. */
  capacity?: boolean;
  isolation?: boolean;
  /** Capacity step length; the profile's own default when absent. */
  minutes?: number;
  isoBots?: number;
  isoMinutes?: number;
  isoCellKeys?: string;
}

export interface SoakProfile {
  name: string;
  about: string;
  /** 'playtest': each step's server runs soakConfig(<the playtest config.toml>). 'minimal': the
   *  defaults plus the fleet keys only (what the script did before profiles). */
  config: 'playtest' | 'minimal';
  minutes: number;
  gates: Gates;
  capacity: (minutes: number) => SoakStep[];
  /** false: the profile has no iso24 step of its own (its capacity steps are the measurement). Default true. */
  isolation?: boolean;
  /** Keys set on every step's config AFTER the fleet keys (OT3-699: the live maxPlayers and valve). */
  overrides?: Record<string, Record<string, unknown>>;
  /** OT3-699: judge the steps by the 100-player verdict (per-slot sim/real over time, ...). */
  scale?: ScaleGates;
}

// The six OT3-209 cells with the most quest-toggled refs (test/phasesim.ts phasedExteriors on the
// retail table): 24 bots -> 4 per cell, so cohorts at different stages share each cell.
export const ISO_CELLKEYS = '-24,19;-5,-5;10,1;-5,9;-22,17;-9,4';
/** Balmora's central exterior cell: the one-cell "town" every hub step stands in. */
const TOWN = '-3,-2';

const spread = (n: number, m: number, name = `cap${n}_spread`): SoakStep =>
  ({ name, kind: 'capacity', bots: n, args: ['--cellkeys', 'spread20', '--layout', 'spread', '--bots', String(n), '--minutes', String(m)] });
const hub = (n: number, m: number, name = `cap${n}_hub`): SoakStep =>
  ({ name, kind: 'capacity', bots: n, args: ['--onecell', '--cellkey', TOWN, '--layout', 'cluster', '--bots', String(n), '--minutes', String(m)] });
const mixed = (n: number, m: number, name = `cap${n}_mixed`): SoakStep =>
  ({ name, kind: 'capacity', bots: n, args: ['--mixed', '0.5', '--bots', String(n), '--minutes', String(m)] });
/** OT3-699: bots placed by named groups of real cells (bots/soak-plan.ts GROUP_PRESETS). */
const groups = (name: string, spec: string, n: number, m: number): SoakStep =>
  ({ name, kind: 'capacity', bots: n, args: ['--groups', spec, '--layout', 'cluster', '--bots', String(n), '--minutes', String(m)] });
/** OT3-699: a refused entry queues and redials like the client; no extra joiner past maxPlayers. */
const QUEUE_ARGS = ['--admit-retry', '--no-join-probe'];
const queued = (s: SoakStep): SoakStep => ({ ...s, args: [...s.args, ...QUEUE_ARGS] });
/** OT3-699: the 100-player towns and the realistic spread: 40/35/25 over Seyda Neen, Balmora and
 *  Vivec's Foreign Quarter, and 60 there in the same proportion plus 40 over 25 separate areas. */
export const TOWNS100 = 'seyda:40,balmora:35,vivecfq:25';
export const SPREAD100 = 'seyda:24,balmora:21,vivecfq:15,spread25:40';
/** The same places with twice the players, so spread200 against spread100 is players and no new map. */
export const TOWNS200 = 'seyda:80,balmora:70,vivecfq:50';
export const SPREAD200 = 'seyda:48,balmora:42,vivecfq:30,spread25:80';
/** OT3-1063 part A (quests with hundreds of strangers): the crowded towns with the isolation bots,
 *  so quests at different stages run inside the crowd, plus the three cells with the most quest refs. */
export const QUEST30 = 'seyda:15,questcells:15';
export const QUEST100 = 'seyda:40,balmora:30,questcells:30';
export const QUEST200 = 'seyda:70,balmora:60,vivecfq:40,questcells:30';
/** The quests with refs in Seyda Neen and the quest cells: left to itself soak.ts picks three, and one cell has none.
 *  ms_nuccius hides somebody everybody else sees (Vodunius Nuccius, Seyda Neen); da_boethiah shows four whom nobody else does. */
const QUEST_IDS = 'ms_fargothring,ms_nuccius,da_boethiah,bm_smugglers,c3_destroydagoth,co_6,bm_skaalattack';
const quests = (name: string, spec: string, n: number, m: number): SoakStep =>
  ({ name, kind: 'isolation', bots: n, args: ['--isolation', '--iso-quests', QUEST_IDS, '--groups', spec, '--layout', 'cluster', '--bots', String(n), '--minutes', String(m), '--no-join-probe', '--admin-token', 'auto'] });

/** The Christmas release (OT3-2245): 256 players. `t`: everybody in the towns new players come to. `e`: an evening, as assumed
 *  and not measured: 30 % where everybody arrives, 28 % in two towns and at quest places, 42 % over 25 separate areas. */
export const XMAS_TOWNS: Readonly<Record<number, string>> = { 100: 'seyda:40,balmora:32,vivecfq:22,questcells:6', 200: 'seyda:80,balmora:64,vivecfq:44,questcells:12', 256: 'seyda:104,balmora:82,vivecfq:55,questcells:15' };
export const XMAS_EVENING: Readonly<Record<number, string>> = { 100: 'seyda:30,balmora:15,vivecfq:8,questcells:5,spread25:42', 200: 'seyda:60,balmora:30,vivecfq:16,questcells:10,spread25:84', 256: 'seyda:77,balmora:38,vivecfq:21,questcells:12,spread25:108' };
/** Christmas night's first hour: everybody new stands in Seyda Neen or has just walked to Balmora. `o` is the worst case, one cell; o100 is that at the cap the release opens with.
 *  Twelve of `s` are elsewhere (storycells): in the two towns nobody locks, kills or hides anything by a quest, so a leak of
 *  that would not show. They cost 19 more held cells (18 before): two outdoor places and one hall. */
export const XMAS_START: Readonly<Record<string, string>> = { s100: 'seyda:53,balmora:35,storycells:12', s200: 'seyda:113,balmora:75,storycells:12', o200: 'seyda:200', o100: 'seyda:100' };
/** One quest of the main story, each guild, house, temple and cult, the writs, the vampires, both expansions and the colony. */
export const FACTION_QUESTS = ['a1_6_addhiranirrinformant', 'b1_unifyurshilaku', 'fg_khajiitbounty', 'mg_stopcompetition', 'tg_ss_greedyslaver', 'il_gnisisblight',
  'tt_falseincarnate', 'ic15_missing_limeware', 'eb_shipment', 'hh_disguisedarmor', 'hr_calderacorrupt', 'ht_theranaclothes', 'mt_writyasalmibaal',
  'va_vampcountess', 'ms_hatandskirt', 'da_sheogorath', 'tr_killgoblins', 'bm_retribution', 'co_12a'] as const;
const factions = (s: SoakStep): SoakStep => ({ ...s, args: [...s.args, '--iso-journal', FACTION_QUESTS.join(',')] });

export const PROFILES: Record<string, SoakProfile> = {
  xmas: {
    name: 'xmas',
    about: '100, 200 and 256 players with quests of every faction, the live cap and valve (256, 72/0.9): t = the towns, e = an evening over 28 areas, eq = the same with the queue and no quests (for one peer), s = everybody in Seyda Neen and Balmora, o = all in Seyda Neen',
    config: 'playtest',
    minutes: 6,
    gates: GATES,
    isolation: false,
    // The Christmas release runs with the script classes on: pinned here, whatever the example config says that day.
    overrides: { server: { maxPlayers: 256 }, sharing: { scriptClasses: true }, simPeer: { admitHeldCellsPerPeer: 72, admitMinSimReal: 0.9 } },
    scale: { ...SCALE_GATES, simRealAvgMin: 0.95 },
    capacity: (m) => [
      ...[100, 200, 256].map((n) => factions(quests(`t${n}`, XMAS_TOWNS[n]!, n, m))),
      ...[100, 200, 256].map((n) => factions(quests(`e${n}`, XMAS_EVENING[n]!, n, m))),
      queued(groups('eq256', XMAS_EVENING[256]!, 256, m)),
      ...Object.entries(XMAS_START).map(([name, spec]) => factions(quests(name, spec, Number(name.slice(1)), m))),
    ],
  },
  // Section 4.3 of the audit: "ten testers in one town" is the unmeasured case. town10 is that;
  // town30 is the whole invite list ([server] maxPlayers = 30) in the same cell; the other two
  // are the list spread over the map and split half and half.
  playtest: {
    name: 'playtest',
    about: 'the 2026-11-16 playtest: 10 and 30 in one town, 30 spread, 30 mixed, with the playtest config',
    config: 'playtest',
    minutes: 5,
    gates: GATES,
    capacity: (m) => [hub(10, m, 'town10'), hub(30, m, 'town30'), spread(30, m, 'spread30'), mixed(30, m, 'mixed30')],
  },
  // OT3-443 (Phase 3 exit "50 in Balmora with peers"): the one-cell ladder with the peer attached.
  hub: {
    name: 'hub',
    about: 'OT3-443: 25 and 50 in one Balmora cell with the peer, with the playtest config',
    config: 'playtest',
    minutes: 10,
    gates: GATES,
    capacity: (m) => [hub(25, m, 'hub25'), hub(50, m, 'hub50')],
  },
  // OT3-441: Raven Rock has 407 phase refs (180 in -24,19); phase keys hash every fact in a cell, so
  // distinct colony stages multiply keys toward the per-cell cap. 15 bots over the cells -24,19 and
  // -25,19 take the 3 quests with the most refs there at up to 5 cohorts each (at least 10 distinct
  // stages in the cell). The step judges peer frame time (the gates), zero capped players
  // (STEP_BUDGETS.ravenrock) and the isolation checks; keys admitted vs capped are in the report.
  ravenrock: {
    name: 'ravenrock',
    about: 'OT3-441: 15 bots at 10+ distinct colony stages in Raven Rock (-24,19 / -25,19), zero capped players',
    config: 'playtest',
    minutes: 5,
    gates: GATES,
    isolation: false,
    capacity: (m) => [{ name: 'ravenrock', kind: 'isolation', bots: 15,
      args: ['--isolation', '--cellkeys', '-24,19;-25,19', '--bots', '15', '--minutes', String(m), '--admin-token', 'auto'] }],
  },
  // OT3-444: a long spread soak; the script probes the databases (bots/db-probe.mjs) before and after
  // and bots/measure.ts growth turns the difference into bytes per active character per month.
  growth: {
    name: 'growth',
    about: 'OT3-444: 30 bots spread for 60 min with the playtest config; cell doc and database growth per character',
    config: 'playtest',
    minutes: 60,
    gates: GATES,
    isolation: false,
    capacity: (m) => [spread(30, m, 'growth30')],
  },
  // OT3-444 / OT3-402: the same load under a bad link; run-playtest-soak.sh --netem or SOAK_ENV
  // shapes the link (bots/measure-loss.sh runs the 1/2/5 % ladder). One town, one spread step.
  loss: {
    name: 'loss',
    about: 'OT3-444: 30 in one town and 30 spread under the link the script shapes (--netem / SOAK_ENV)',
    config: 'playtest',
    minutes: 5,
    gates: GATES,
    isolation: false,
    capacity: (m) => [hub(30, m, 'loss30_town'), spread(30, m, 'loss30_spread')],
  },
  // OT3-699 (maintainer: "we want minimum of 100 players"): does the VPS hold 100? The live config
  // (DECISIONS-V2 rows 9 and 15: maxPlayers 100, the admission valve on at 72 cells / 0.8) on the
  // playtest tables; run with --cpus 6.5 (the VPS's share) and once more each with --cluster 4:1
  // and --cluster 5:1. A refused entry queues (--admit-retry); the verdict is SCALE_GATES.
  scale100: {
    name: 'scale100',
    about: 'OT3-699: 100 players, live config (maxPlayers 100, valve 72/0.8): one Balmora cell, three towns 40/35/25, towns + 25 areas',
    config: 'playtest',
    minutes: 10,
    gates: GATES,
    isolation: false,
    overrides: { server: { maxPlayers: 100 }, simPeer: { admitHeldCellsPerPeer: 72, admitMinSimReal: 0.8 } },
    scale: SCALE_GATES,
    capacity: (m) => [hub(100, m, 'hub100'), groups('towns100', TOWNS100, 100, m), groups('spread100', SPREAD100, 100, m)].map(queued),
  },
  // 200 players on the same places as scale100. spread200 needs about 252 held cells, so 4 peer slots
  // at the least (72 each): run it with --cluster 5:1 and 6:1; alone it only proves the queue.
  scale200: {
    name: 'scale200',
    about: '200 players on scale100\'s places (maxPlayers 220, valve 72/0.8): three towns 80/70/50, towns + 25 areas',
    config: 'playtest',
    minutes: 10,
    gates: GATES,
    isolation: false,
    overrides: { server: { maxPlayers: 220 }, simPeer: { admitHeldCellsPerPeer: 72, admitMinSimReal: 0.8 } },
    scale: SCALE_GATES,
    capacity: (m) => [groups('towns200', TOWNS200, 200, m), groups('spread200', SPREAD200, 200, m)].map(queued),
  },
  // Quests in the loop at 30, 100 and 200 players. 36, 45 and 54 held cells, so one peer is inside
  // the valve's 72 and any slowdown is players, not map. A bot the valve or maxPlayers refuses fails
  // the step (the isolation bots cannot queue). Run it alone and once more with --cluster 5:1.
  questcrowd: {
    name: 'questcrowd',
    about: 'quests at different stages inside a crowd: 30, 100 and 200 players over the towns and the cells with the most quest refs',
    config: 'playtest',
    minutes: 10,
    gates: GATES,
    isolation: false,
    overrides: { server: { maxPlayers: 220 }, simPeer: { admitHeldCellsPerPeer: 72, admitMinSimReal: 0.8 } },
    scale: SCALE_GATES,
    capacity: (m) => [quests('quest30', QUEST30, 30, m), quests('quest100', QUEST100, 100, m), quests('quest200', QUEST200, 200, m)],
  },
  default: {
    name: 'default',
    about: 'the OT3-308 steps on default settings: 15 and 30 spread, 30 in one cell, 30 mixed',
    config: 'minimal',
    minutes: 5,
    gates: GATES,
    capacity: (m) => [spread(15, m), spread(30, m), hub(30, m), mixed(30, m)],
  },
  full: {
    name: 'full',
    about: 'the OT3-139 matrix on default settings: 25/50/100 bots x spread / one cell / mixed',
    config: 'minimal',
    minutes: 10,
    gates: GATES,
    capacity: (m) => [25, 50, 100].flatMap((n) => [spread(n, m), hub(n, m), mixed(n, m)]),
  },
};

export function getProfile(name: string): SoakProfile {
  const p = Object.hasOwn(PROFILES, name) ? PROFILES[name] : undefined;
  if (!p) throw new Error(`unknown soak profile "${name}" (known: ${Object.keys(PROFILES).join(', ')})`);
  return p;
}

const posInt = (what: string, v: number | undefined, dflt: number): number => {
  const n = v ?? dflt;
  if (!Number.isInteger(n) || n < 1) throw new Error(`${what} must be a whole number of at least 1, got ${String(v)}`);
  return n;
};

/** The steps of a profile, capacity first, then the isolation step. */
export function profileSteps(name: string, o: StepOptions = {}): SoakStep[] {
  const p = getProfile(name);
  const doCap = o.capacity ?? true;
  const doIso = (o.isolation ?? true) && p.isolation !== false;
  if (!doCap && !doIso) throw new Error('nothing to run: capacity and isolation are both off');
  const steps: SoakStep[] = [];
  if (doCap) steps.push(...p.capacity(posInt('--minutes', o.minutes, p.minutes)));
  if (doIso) {
    const bots = posInt('--iso-bots', o.isoBots, 24);
    const minutes = posInt('--iso-minutes', o.isoMinutes, 5);
    const keys = o.isoCellKeys ?? ISO_CELLKEYS;
    if (!/^-?\d+,-?\d+(;-?\d+,-?\d+)*$/.test(keys)) throw new Error(`--iso-cellkeys must be exterior cell keys like "-3,-2;10,1", got "${keys}"`);
    steps.push({ name: `iso${bots}`, kind: 'isolation', bots,
      args: ['--isolation', '--cellkeys', keys, '--bots', String(bots), '--minutes', String(minutes), '--admin-token', 'auto'] });
  }
  for (const s of steps) {
    if (!/^[a-z0-9_]+$/.test(s.name)) throw new Error(`step name "${s.name}" must be [a-z0-9_]+ (it becomes a directory and an account prefix)`);
    for (const a of s.args) if (/[\s|]/.test(a)) throw new Error(`step ${s.name}: argument "${a}" holds a space or a |`);
  }
  return steps;
}

/** The line format run-playtest-soak.sh reads. */
export const stepLine = (s: SoakStep): string => `${s.name}|${s.kind}|${s.bots}|${s.args.join(' ')}`;

// ---------------------------------------------------------------- the step's config.toml

/** Tables copied from the base config. Everything else in it is left behind. */
export const KEPT_TABLES = ['rules', 'sharing', 'limits', 'economy', 'phases', 'simPeer', 'content', 'presence', 'time',
  'cellReset', 'bounties', 'festivals', 'strongholds', 'worldEvents', 'moderation', 'authority', 'persist'] as const;
/** Keys of kept tables that describe the deployment, not the game: never copied. */
export const DROPPED_KEYS: Record<string, readonly string[]> = {
  limits: ['trustedProxies', 'cdnClientIpHeader', 'cdnRanges', 'maxConnsPerIp', 'loginPerMinPerIp', 'harness'],
  simPeer: ['binary', 'configDir', 'userDataDir', 'osgStatsFile'],
};
/** What a fleet from one address needs. Applied last. */
export const FLEET = { maxPlayers: 256, maxConnsPerIp: 1000, loginPerMinPerIp: 100000 } as const;

type Table = Record<string, unknown>;
const isTable = (v: unknown): v is Table => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date);

/** Every string anywhere under `v` that still holds a <PLACEHOLDER>, as dotted key paths. */
function placeholdersIn(v: unknown, path: string, out: string[]): void {
  if (typeof v === 'string') { if (/<[A-Z][A-Z0-9_]*>/.test(v)) out.push(path); }
  else if (Array.isArray(v)) v.forEach((x, i) => placeholdersIn(x, `${path}[${i}]`, out));
  else if (isTable(v)) for (const [k, x] of Object.entries(v)) placeholdersIn(x, `${path}.${k}`, out);
}

export interface SoakConfig {
  toml: string;
  /** `table.key = value` for every key taken from the base, sorted. Game settings only. */
  kept: string[];
  /** Top-level tables of the base that were left behind. */
  dropped: string[];
}

export function soakConfig(base: string | null, o: { token: string; osgStats?: boolean; farActorTick?: number; farAi?: boolean; scriptClasses?: boolean; overrides?: SoakProfile['overrides'] }): SoakConfig {
  if (!/^[A-Za-z0-9<>_-]+$/.test(o.token)) throw new Error('the metrics token must be letters, digits, - or _');
  const out: Record<string, Table> = {};
  const kept: string[] = [];
  const dropped: string[] = [];
  if (base !== null) {
    let doc: Table;
    try { doc = parse(base) as Table; } catch (err) { throw new Error(`the base config is not valid TOML: ${(err as Error).message}`); }
    for (const [name, value] of Object.entries(doc)) {
      if (!(KEPT_TABLES as readonly string[]).includes(name) || !isTable(value)) { dropped.push(name); continue; }
      const t: Table = {};
      for (const [k, v] of Object.entries(value)) {
        if (DROPPED_KEYS[name]?.includes(k)) continue;
        t[k] = v;
        kept.push(`${name}.${k} = ${JSON.stringify(v)}`);
      }
      if (Object.keys(t).length > 0) out[name] = t;
    }
    const left: string[] = [];
    for (const [name, t] of Object.entries(out)) placeholdersIn(t, name, left);
    if (left.length) throw new Error(`the base config still has a <PLACEHOLDER> in ${left.join(', ')}: fill it in or remove the key`);
  }
  out['server'] = { maxPlayers: FLEET.maxPlayers };
  // The bots arrive through docker's NAT, not loopback, so password login needs harness auth; the
  // port is published on 127.0.0.1 only. No [server] password: the peer's own is generated.
  out['login'] = { allowHarnessAuth: true };
  out['limits'] = { ...(out['limits'] ?? {}), maxConnsPerIp: FLEET.maxConnsPerIp, loginPerMinPerIp: FLEET.loginPerMinPerIp };
  out['metrics'] = { enabled: true, token: o.token };
  if (o.osgStats) out['simPeer'] = { ...(out['simPeer'] ?? {}), osgStatsFile: '/data/peer-osgstats.txt' };
  // OT3-656: the A/B switch of the peer's distance-tiered actors (0 = off); absent = the config's own.
  if (o.farActorTick !== undefined) {
    if (!(o.farActorTick === 0 || (Number.isInteger(o.farActorTick) && o.farActorTick >= 2 && o.farActorTick <= 20))) throw new Error('--far-actor-tick is 0 (off) or 2..20');
    out['simPeer'] = { ...(out['simPeer'] ?? {}), farActorTick: o.farActorTick };
  }
  // OT3-698: the A/B switch of far-actor AI decimation inside the processing range ([simPeer] farAi,
  // off by default); absent = the config's own. farAiDistance / farAiEvery stay the config's.
  if (o.farAi !== undefined) out['simPeer'] = { ...(out['simPeer'] ?? {}), farAi: o.farAi };
  // The profile's own keys win over the base and the fleet (OT3-699: maxPlayers 100 is the cap
  // under test, not the fleet's 256).
  for (const [t, kv] of Object.entries(o.overrides ?? {})) out[t] = { ...(out[t] ?? {}), ...kv };
  // The A/B switch of the script classes ([sharing] scriptClasses): last, over a profile that pins them.
  if (o.scriptClasses !== undefined) out['sharing'] = { ...(out['sharing'] ?? {}), scriptClasses: o.scriptClasses };
  return { toml: stringify(out) + '\n', kept: kept.sort(), dropped: dropped.sort() };
}

/** What run-playtest-soak.sh writes to <out>/profile.json for the verdict. */
export function profileMeta(name: string, o: { gates?: string; base?: string } = {}):
  { profile: string; config: string; base: string | null; gates: Gates; scale?: ScaleGates } {
  const p = getProfile(name);
  if (p.config === 'playtest' && !o.base) throw new Error(`profile ${p.name} runs with the playtest config: pass --base <config.toml>`);
  return { profile: p.name, config: o.base ? 'playtest' : 'minimal', base: o.base ?? null, gates: parseGates(o.gates, p.gates),
    ...(p.scale ? { scale: { ...p.scale } } : {}) };
}

// ---------------------------------------------------------------- CLI

function cli(argv: string[]): number {
  const [cmd, ...rest] = argv;
  const flags = new Set<string>();
  const vals = new Map<string, string>();
  const VALUE = ['profile', 'minutes', 'iso-bots', 'iso-minutes', 'iso-cellkeys', 'token', 'base', 'gates', 'far-actor-tick', 'far-ai', 'script-classes'];
  const FLAG = ['capacity', 'isolation', 'osg-stats'];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!.replace(/^--/, '');
    if (!rest[i]!.startsWith('--')) throw new Error(`unexpected argument ${rest[i]!}`);
    if (FLAG.includes(a)) flags.add(a);
    else if (VALUE.includes(a)) {
      const v = rest[++i];
      if (v === undefined) throw new Error(`--${a} needs a value`);
      vals.set(a, v);
    } else throw new Error(`unknown option --${a}`);
  }
  const n = (k: string): number | undefined => (vals.has(k) ? Number(vals.get(k)) : undefined);
  const profile = vals.get('profile') ?? 'default';
  if (cmd === 'list') {
    for (const p of Object.values(PROFILES)) console.log(`${p.name.padEnd(9)} ${p.about}`);
    return 0;
  }
  if (cmd === 'wants') {
    console.log(getProfile(profile).config);
    return 0;
  }
  if (cmd === 'steps') {
    const only = flags.has('capacity') !== flags.has('isolation');
    const steps = profileSteps(profile, {
      capacity: only ? flags.has('capacity') : true, isolation: only ? flags.has('isolation') : true,
      minutes: n('minutes'), isoBots: n('iso-bots'), isoMinutes: n('iso-minutes'), isoCellKeys: vals.get('iso-cellkeys'),
    });
    for (const s of steps) console.log(stepLine(s));
    return 0;
  }
  if (cmd === 'config') {
    const token = vals.get('token');
    if (!token) throw new Error('config needs --token');
    const base = vals.get('base');
    const farActorTick = n('far-actor-tick');
    const fa = vals.get('far-ai');
    if (fa !== undefined && fa !== '0' && fa !== '1') throw new Error('--far-ai is 0 (off) or 1 (on)');
    const sc = vals.get('script-classes');
    if (sc !== undefined && sc !== '0' && sc !== '1') throw new Error('--script-classes is 0 (off) or 1 (on)');
    const overrides = vals.has('profile') ? getProfile(profile).overrides : undefined;
    const c = soakConfig(base ? readFileSync(base, 'utf8') : null, { token, osgStats: flags.has('osg-stats'), ...(farActorTick === undefined ? {} : { farActorTick }),
      ...(fa === undefined ? {} : { farAi: fa === '1' }), ...(sc === undefined ? {} : { scriptClasses: sc === '1' }), overrides });
    process.stdout.write(c.toml);
    if (base) {
      console.error(`kept from ${base} (${c.kept.length} keys):`);
      for (const k of c.kept) console.error(`  ${k}`);
      console.error(`left behind: ${c.dropped.length ? c.dropped.map((t) => `[${t}]`).join(' ') : 'nothing'}`);
    }
    console.error(`set for the fleet: [server] maxPlayers = ${FLEET.maxPlayers}; [login] allowHarnessAuth = true; `
      + `[limits] maxConnsPerIp = ${FLEET.maxConnsPerIp}, loginPerMinPerIp = ${FLEET.loginPerMinPerIp}; [metrics] enabled, a per-run token`);
    if (overrides) {
      console.error(`set by profile ${profile} (last, over the base and the fleet): `
        + Object.entries(overrides).map(([t, kv]) => `[${t}] ${Object.entries(kv).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join(', ')}`).join('; '));
    }
    const classes = (parse(c.toml) as { sharing?: { scriptClasses?: boolean } }).sharing?.scriptClasses;
    console.error(`script classes: ${classes === undefined ? 'the server default' : classes ? 'ON' : 'OFF'}${sc === undefined ? '' : ' (SCRIPT_CLASSES)'}`);
    return 0;
  }
  if (cmd === 'meta') {
    const m = profileMeta(profile, { gates: vals.get('gates'), base: vals.get('base') });
    console.log(JSON.stringify(m));
    console.error(`thresholds: ${m.scale ? describeScaleGates(m.scale) : describeGates(m.gates)}`);
    return 0;
  }
  throw new Error('usage: soak-profiles.ts steps|config|meta|wants|list [options] (see the file header)');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = cli(process.argv.slice(2)); } catch (err) { console.error(`soak-profiles: ${(err as Error).message}`); process.exitCode = 2; }
}
