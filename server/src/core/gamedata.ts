// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Game data detection: does this server have usable game data of its own?
//
// The world needs it: the sim peer runs the server's own game data and is the only thing that
// simulates NPCs. Without it (or without a peer binary) server.ts boots in SETUP MODE and
// refuses players; there is no client-simulated fallback (the old "tier 1" is gone). Only the
// test entry point (testhost.ts, requireGameData:false) runs a world without it.
//
// This module ONLY validates and reports. It deliberately does NOT build a content manifest:
// a real client's list starts `builtin.omwscripts`, `openmw-template.omwgame` — both from the
// ENGINE's resources, not from any data folder — so no directory scan can reproduce it. The
// authoritative manifest comes from the sim peer itself (see ContentGate.setAuthoritative).

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { log } from '../log';
import { MODS_SUBDIR, type ModStack } from './mods';

export interface GameData {
  ok: boolean;
  dir: string;
  /** Content files present, official masters first then mods — for the generated peer cfg. */
  contentFiles: string[];
  /** Archives present, for the peer's fallback-archive lines. Never part of a manifest. */
  archives: string[];
  /** What a partial drop lacks. Non-empty implies !ok. */
  missing: string[];
  /** Human-readable, logged verbatim at boot so a degrade is never silent. */
  reason: string;
}

// Morrowind's three official masters and the archive each one needs. An .esm without its .bsa
// loads, then renders and simulates `marker_error` for everything — observed directly during
// the Phase H spike. That is strictly worse than an empty folder, because it looks like it
// works. Hence pairing is REQUIRED, not advisory.
const OFFICIAL: readonly { esm: string; bsa: string }[] = [
  { esm: 'Morrowind.esm', bsa: 'Morrowind.bsa' },
  { esm: 'Tribunal.esm', bsa: 'Tribunal.bsa' },
  { esm: 'Bloodmoon.esm', bsa: 'Bloodmoon.bsa' },
];

// .omwscripts was missing here, and nowhere else in this codebase recognised it either. It is
// how a Lua mod attaches itself to the game, which is most of the modern OpenMW ecosystem, so
// every one of them installed and then silently never loaded.
const CONTENT_EXT = /\.(esm|esp|omwaddon|omwgame|omwscripts)$/i;
// .ba2 matched in api-mods.ts but not here, so one showed up in the dashboard's archive list and
// never became a fallback-archive= line. Same set in both places now.
const ARCHIVE_EXT = /\.(bsa|ba2)$/i;

/**
 * Inspect `dir` and decide whether a sim peer could actually run against it.
 * Never throws: an unreadable or absent folder is simply not ok.
 *
 * `order` is the operator's load order from the dashboard's mod manager (modlist.json),
 * already reconciled against the folder. Omitted, or empty, means the historical behaviour:
 * alphabetical within each tier.
 */
export function detectGameData(dir: string, order?: { file: string; enabled: boolean }[]): GameData {
  const none = (reason: string): GameData => ({
    ok: false, dir, contentFiles: [], archives: [], missing: [], reason,
  });

  if (!existsSync(dir)) return none(`no game data directory at ${dir}`);
  let names: string[];
  try {
    if (!statSync(dir).isDirectory()) return none(`${dir} is not a directory`);
    // withFileTypes so DIRECTORIES are skipped below. Mods live in gamedata/mods/<slug>/, and
    // without this a mod folder that happened to be called Foo.esm would be read as a plugin.
    names = readdirSync(dir, { withFileTypes: true })
      .filter((e) => !e.isDirectory())
      .map((e) => e.name);
  } catch (err) {
    return none(`cannot read ${dir}: ${String(err)}`);
  }
  if (names.length === 0) return none(`game data directory ${dir} is empty`);

  // Case-insensitive lookup: operators copy from Windows installs, and the on-disk casing of
  // "Morrowind.esm" varies. Keep the real name for the cfg we generate.
  const byLower = new Map(names.map((n) => [n.toLowerCase(), n]));
  const has = (n: string): string | undefined => byLower.get(n.toLowerCase());

  if (!has('Morrowind.esm')) {
    return none(`no Morrowind.esm in ${dir} — the sim peer needs game data to simulate`);
  }

  // Pair each PRESENT official master with its archive.
  //
  // THE EXPANSIONS ARE OPTIONAL CONTENT, THE BASE GAME IS NOT. Every present master used to
  // load unconditionally, so switching Tribunal off in the dashboard changed nothing and the
  // checkbox was a lie. Playing vanilla Morrowind with the expansions installed but not loaded
  // is a legitimate thing to want, and it is exactly what a load order is for.
  //
  // Morrowind.esm is never disableable: it is the game. The guard above already refuses a
  // folder without it, and an explicit disable here would produce a world with no content.
  const disabled = new Set(
    (order ?? []).filter((e) => !e.enabled).map((e) => e.file.toLowerCase()));
  const missing: string[] = [];
  const contentFiles: string[] = [];
  for (const { esm, bsa } of OFFICIAL) {
    const foundEsm = has(esm);
    if (!foundEsm) continue;
    if (esm.toLowerCase() !== 'morrowind.esm' && disabled.has(esm.toLowerCase())) continue;
    // Only for a master that is actually loading: a missing .bsa beside a switched-off
    // expansion is not an incomplete install, it is an expansion nobody asked to load.
    if (!has(bsa)) missing.push(bsa);
    contentFiles.push(foundEsm);
  }
  if (missing.length) {
    return {
      ok: false, dir, contentFiles: [], archives: [], missing,
      reason: `game data in ${dir} is incomplete — missing ${missing.join(', ')}`
        + ' (an .esm without its .bsa simulates a broken world, so this is refused)',
    };
  }

  // Mods after the official masters: .esm as masters, then .esp plugins, each alphabetical.
  // Mirrors the browser client's ordering (play/index.html) so a generated cfg and a player's
  // client agree; the AUTHORITATIVE list still comes from the peer, not from here.
  const officialLower = new Set(
    OFFICIAL.flatMap(({ esm, bsa }) => [esm.toLowerCase(), bsa.toLowerCase()]));
  const byName = (a: string, b: string): number =>
    (a.toLowerCase() < b.toLowerCase() ? -1 : 1);
  const modEsm: string[] = [];
  const modEsp: string[] = [];
  const archives: string[] = [];
  for (const n of names) {
    const lower = n.toLowerCase();
    if (ARCHIVE_EXT.test(lower)) { archives.push(n); continue; }
    if (officialLower.has(lower) || !CONTENT_EXT.test(lower)) continue;
    if (/\.esm$/i.test(lower)) modEsm.push(n);
    else modEsp.push(n);
  }
  modEsm.sort(byName);
  modEsp.sort(byName);
  // OFFICIAL ARCHIVES FIRST, in their own order, then the rest alphabetically -- the order
  // the browser registers them in (index.html buildLoadOrder). A later fallback-archive=
  // wins, so sorting everything alphabetically put a top-level replacer BSA whose name sorts
  // before "Tribunal" UNDER the official one on the peer while it won in the browser:
  // different meshes and different collision for the same world (backlog 303).
  const officialBsa = OFFICIAL.map(({ bsa }) => bsa.toLowerCase());
  const officialRank = (a: string): number => {
    const i = officialBsa.indexOf(a.toLowerCase());
    return i < 0 ? OFFICIAL.length : i;
  };
  archives.sort((a, b) => officialRank(a) - officialRank(b) || byName(a, b));

  // The operator's own load order, when the dashboard's mod manager has written one,
  // replaces the alphabetical guess for the MOD tier only. Masters keep their fixed order —
  // Morrowind requires it — and .esm still precedes .esp, so this reorders within the tiers
  // rather than letting a UI produce a load order the engine would reject.
  //
  // Three states, and they are genuinely different: listed-and-enabled loads where the
  // operator put it, listed-and-disabled does NOT load, and a file the list has never heard
  // of loads at the end. That last case is a mod copied in since the list was saved, and
  // dropping it would produce "I added the mod and nothing happened" — unfalsifiable from
  // the operator's side of the screen.
  let orderedMods = [...modEsm, ...modEsp];
  if (order && order.length > 0) {
    const known = new Set(orderedMods.map((m) => m.toLowerCase()));
    const mentioned = new Set(order.map((e) => e.file.toLowerCase()));
    const chosen = order
      .filter((e) => e.enabled && !officialLower.has(e.file.toLowerCase()) && known.has(e.file.toLowerCase()))
      .map((e) => e.file);
    const unmentioned = orderedMods.filter((m) => !mentioned.has(m.toLowerCase()));
    const rank = (f: string): number => (/\.esm$/i.test(f) ? 0 : 1);
    orderedMods = [...chosen, ...unmentioned].sort((a, b) => rank(a) - rank(b));
  }

  const all = [...contentFiles, ...orderedMods];
  const mods = modEsm.length + modEsp.length;
  return {
    ok: true, dir, contentFiles: all, archives, missing: [],
    reason: `game data ok: ${all.join(', ')}`
      + (mods > 0 ? ` (${mods} mod plugin(s))` : ''),
  };
}

/**
 * The openmw.cfg a sim peer needs for this data. Modelled on the config proven to work in the
 * Phase H spike (data= / content= in order / fallback-archive= per BSA / resources=).
 *
 * KNOWN LIMITATION, deliberately not hidden: a generated cfg has none of the several hundred
 * `fallback=` entries that openmw-iniimporter derives from Morrowind.ini. The spike booted and
 * simulated Seyda Neen without them, so core simulation is fine, but weather and some GMST-
 * adjacent behaviour may differ from a full desktop install.
 */
export function buildPeerCfg(data: GameData, resourcesDir: string, stack?: ModStack): string {
  // ONE data= PER MOD, in the operator's order. That ordering is the whole point: OpenMW
  // resolves a loose-file conflict in favour of the LAST data= directory holding the file, so
  // the position of a mod in this list is the operator choosing which one wins. The base game
  // is first, so every mod can override it.
  //
  // content= is a SEPARATE order from data= — it decides which plugin has the final say on a
  // record rather than on a file — and masters must precede plugins. resolveMods() has already
  // sorted that out; this just lays the lines down.
  const mods = stack ?? { dataDirs: [], content: [], groundcover: [], archives: [] } as Pick<ModStack, 'dataDirs' | 'content' | 'groundcover' | 'archives'>;
  const lines = [
    '# GENERATED by openmw-mp for the Phase H simulation peer. Edits are overwritten.',
    `data=${data.dir}`,
    ...mods.dataDirs.map((d) => `data=${join(data.dir, d)}`),
    ...data.contentFiles.map((c) => `content=${c}`),
    ...mods.content.map((c) => `content=${c}`),
    // Last, matching where the browser client appends it.
    'content=mp.omwscripts',
    // Backlog 301: grass is instanced, not addressable -- tens of thousands of refs per
    // exterior the peer would otherwise simulate. groundcover= keeps it out of the content
    // list, and so out of the manifest the gate compares.
    ...(mods.groundcover ?? []).map((g) => `groundcover=${g}`),
    ...data.archives.map((a) => `fallback-archive=${a}`),
    // After the base game's: a later fallback-archive= wins, and a mod's own archive should
    // beat vanilla rather than the other way round.
    ...mods.archives.map((a) => `fallback-archive=${a}`),
    `resources=${resourcesDir}`,
  ];
  return lines.join('\n') + '\n';
}

/**
 * settings.cfg for the sim peer. WITHOUT THIS THE PEER EATS A WHOLE CORE: it renders headless,
 * so nothing paces its main loop — no vsync, and OpenMW's default `framerate limit = 0` means
 * unlimited — and it spins as fast as the CPU allows. Measured at 96-97% of a core each, which
 * on a machine also running the player's browser is felt directly as movement lag: the server's
 * 15 Hz broadcast tick cannot keep time when the box is saturated.
 *
 * 20 fps is deliberate. The peer exists to simulate NPCs and hold cell authority, and the wire
 * carries poses at 15 Hz, so anything above the broadcast rate is work nobody can observe.
 */
export function buildPeerSettings(opts: { meshCleanup?: boolean; meshCollisionFixes?: boolean } = {}): string {
  return [
    '# GENERATED by openmw-mp for the Phase H simulation peer. Edits are overwritten.',
    '[Video]',
    // THE ACTOR STREAM RATE. The peer broadcasts NPC positions once per frame (actors.lua),
    // so this number is the rate players receive them at — it is not just a CPU knob. 20 is
    // the balance point: below it the client interpolator runs short of snapshots to blend
    // between, above it costs cycles nobody can perceive (the server re-batches at 15 Hz).
    'framerate limit = 20',
    'vsync mode = 0',
    '[Shadows]',
    'enable shadows = false',
    '[Water]',
    'shader = false',
    // Preloading warms caches for cells the player is ABOUT to walk into. The peer does not
    // walk anywhere — it is parked on its cluster anchor — so every preloaded cell is memory
    // held for a visit that never happens, on a background thread that costs CPU to run.
    '[Cells]',
    'preload enabled = false',
    // NOTE ON AI PROCESSING RANGE, deliberately left at the engine default.
    //
    // An earlier version of this raised it to 24576 as a workaround: AI is only processed within
    // `actors processing range` of the peer, the default is 7168, and an exterior cell is 8192 —
    // so NPCs near any player the peer was not parked beside got no AI at all. That was the
    // "some NPCs never attack or aggro" report.
    //
    // Fixed properly in the engine instead (`mwmechanics/actors.cpp`): the gate now measures to
    // the nearest SIM ANCHOR as well as to the player, which is what the visibility check a few
    // hundred lines above it had always done. Anchors sit on occupied cells, so the default range
    // around each one is exactly right, and inflating it here would only make the peer simulate
    // cells nobody is standing in.
    // The world map is a rendered image nobody looks at: this peer has no UI. 18px per
    // exterior cell across Vvardenfell is a several-megabyte RGBA surface built at startup.
    // 1 is the floor the setting accepts, not a disable, but it takes the cost to ~nothing.
    '[Map]',
    'global map cell size = 1',
    // E4/E6 trims, all config-only so the engine keeps zero extra headless branches:
    // - object paging batches static geometry for DRAW distance; the peer draws nothing,
    //   and every merged batch is CPU+RAM spent on a view nobody has
    // - groundcover is purely visual and never collides
    // - post-processing manages render targets for a swapchain that is never presented
    // - the navmesh tile cache default is sized for a player sweeping the map; the peer's
    //   anchors move rarely, so a quarter of the default keeps the working set hot
    '[Terrain]',
    'object paging = false',
    '[Groundcover]',
    'enabled = false',
    '[Post Processing]',
    'enabled = false',
    '[Navigator]',
    'max nav mesh tiles cache size = 268435456',
    // Finding 1750: the tiles a navmesh can hold, shared by everybody who is outdoors. The two go together: tile and
    // polygon share 22 bits. 1024 x 4096 is one player's circle in single player; 2048 x 2048 is two such circles, or
    // eight of 7,800 u. The busiest tile of a real navmesh.db (833 tiles about Seyda Neen) has 85 polygons.
    'max polygons per tile = 2048',
    'max tiles number = 2048',
    // Finding 1811: navmesh.db grew by 65 MB in 23 hours of play, and the engine's own limit is 2 GB. When this is
    // reached nothing new is kept, and a tile that is not in it is computed again: as before the first visit.
    'max navmeshdb file size = 1073741824',
    // Finding 2213: after each change of the places it holds, the engine waited, however long it took, for the tiles about
    // the simulator's OWN body at startCell. Nobody plays there, and since finding 1750 they are built in turn with the
    // players' tiles, or last of all: everybody's NPCs stood still for up to 67 s. 0 = no wait. It never covered anywhere
    // but Seyda Neen; a walker whose tiles are not there yet manages as it does everywhere else (findings 1325, 1750).
    'wait until min distance to player = 0',
    // PHYSICS ON THE MAIN THREAD, deliberately (#267 had moved it off for parallelism). Async
    // physics lands a body's move one frame AFTER the frame whose scripts read its position,
    // so every avatar pose the peer streams was one frame (50 ms at the 20 fps cap) behind the
    // input seq stamped on it, and the owner was corrected toward that gap on every step:
    // 15-25 u typical, 30-50 u p95, while running (dev box telemetry, 2026-09-23). A peer at
    // 20 fps has the headroom (~40% of one core measured there); a correct pose does not.
    '[Physics]',
    'async num threads = 0',
    // OT3-210: the same load-time mesh cleanup the browsers run (they read the value from
    // mwdata-mods.json). The texture atlas (OT3-211) is visual only, so the peer skips its cost.
    '[Models]',
    `mesh cleanup = ${opts.meshCleanup === false ? 'false' : 'true'}`,
    'texture atlas = false',
    // OT3-1131: the fix list's collision entries, the same value the browsers are told.
    `mesh fix collision = ${opts.meshCollisionFixes === true ? 'true' : 'false'}`,
    // OT3-1063 finding 292: WALKERS STEER ROUND WHO STANDS IN THE ROAD. With the engine default
    // (off) a walker had only ObstacleCheck's blind side-steps, and an actor standing still was an
    // obstacle for as long as it stood: s1570's AiTravel wedged 50 s on the Imperial Templar who
    // stands on Ebonheart's causeway, and a friend's avatar parked on a bridge stopped an escort the
    // same way. Every player sees the peer's motion, so it is the peer that must steer. Avatars and
    // puppets are never steered (actors.cpp predictAndAvoidCollisions); idle wanderers give way.
    '[Game]',
    'NPCs avoid collisions = true',
    'NPCs give way = true',
    // OT3-2570: easing between movements (?animblend=1) is for eyes. An arrow leaves from the drawn hand, and the
    // peer's is the one that hits: its hand must be where the animation has it.
    'smooth animation transitions = false',
    '',
  ].join('\n');
}

/** Conventional location: <dataDir>/gamedata — the operator drops their files here. */
/**
 * Resolve the sim-peer binary. An explicit [simPeer] binary always wins; an empty value
 * probes the conventional install locations (the tier2 image puts it at /usr/local/bin).
 * Returns '' when nothing is found — the caller logs the tier either way.
 */
export function findPeerBinary(configured: string, probe: (p: string) => boolean = existsSync): string {
  if (configured) return configured;
  for (const p of ['/usr/local/bin/openmw', '/usr/bin/openmw', '/opt/openmw/bin/openmw']) {
    if (probe(p)) return p;
  }
  return '';
}

export function gameDataDir(dataDir: string): string {
  return join(dataDir, 'gamedata');
}

/**
 * sha256 per CONTENT file, for `[content] enforce = "strict"`.
 *
 * ARCHIVES ARE DELIBERATELY NOT HASHED. Measured in play/mwdata: content files total ~90 MB
 * (Morrowind 76.1 + Tribunal 4.3 + Bloodmoon 9.2) against ~471 MB of BSAs. Gameplay records —
 * items, stats, NPCs, spells, everything worth cheating with — live in the content files;
 * BSAs hold meshes, textures and sounds, so tampering there changes what a player SEES, not
 * the balance. Hashing them would be ~7x the cost for little security value, and far worse in
 * the browser: the client streams archives on demand via range reads, so hashing one would
 * force a full download of a file it otherwise never reads end to end. Content files are
 * already read in full at load, so hashing them costs no extra I/O.
 *
 * Returns a LOWERCASED name -> sha256 map (content names are case-insensitive, see
 * ContentGate.key). Installed mods' enabled plugins (gamedata/mods/<slug>/<file>) are hashed
 * too, so the peer's authoritative manifest carries a hash for every server-served plugin
 * (backlog 299). Unreadable files are omitted rather than throwing: a hash we could not
 * compute must not become a refusal for every player.
 */
export function hashContentFiles(
  data: GameData,
  mods: { slug: string; enabled: boolean; plugins: { file: string; enabled: boolean }[] }[] = [],
  stack?: Pick<ModStack, 'refused'>,
): Map<string, string> {
  const out = new Map<string, string>();
  if (!data.ok) return out;
  const paths = data.contentFiles.map((name) => [name, join(data.dir, name)] as const);
  // A mod refused for shadowing a stock file is not loaded by anything, so its copy must not
  // hash over the stock one; an APPROVED swap is hashed here, later in `paths`, and so wins the
  // map entry -- the manifest then names the bytes the world actually runs.
  const refused = new Set((stack?.refused ?? []).map((r) => r.slug));
  for (const m of mods) {
    if (!m.enabled || refused.has(m.slug)) continue;
    for (const p of m.plugins) {
      if (p.enabled) paths.push([p.file, join(data.dir, MODS_SUBDIR, m.slug, p.file)]);
    }
  }
  for (const [name, path] of paths) {
    try {
      const buf = readFileSync(path);
      out.set(name.toLowerCase(), createHash('sha256').update(buf).digest('hex'));
    } catch (err) {
      log('warn', 'gamedata.hash_failed', { file: name, error: String(err) });
    }
  }
  return out;
}
