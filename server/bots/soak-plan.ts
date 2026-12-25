// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Pure planning pieces of bots/soak.ts (OT3-281), kept apart so they are unit-testable
// without a server: which group/cell a bot lands in under --mixed, which quest stage a bot
// owns under --quests, and the cross-character leak detector that reads back what the
// server holds for each bot's character.

// ---------------------------------------------------------------- shape (--mixed)

// Bot i is a HUB bot iff the running count floor((i+1)*f) steps up at i. Every prefix of the
// fleet therefore holds round-down(n*f) hub bots, so the split is the same whatever the final
// size and a rerun places the same bots in the same group.
export function isHubBot(i: number, hubFraction: number): boolean {
  return Math.floor((i + 1) * hubFraction) > Math.floor(i * hubFraction);
}

export interface BotShape {
  group: 'hub' | 'spread';
  // Index of this bot inside its group, and the cell key it starts in.
  groupIndex: number;
  cellKey: string;
}

export function mixedShape(i: number, hubFraction: number, hubKeys: string[], spreadKeys: string[]): BotShape {
  let hubBefore = 0;
  for (let k = 0; k < i; k++) if (isHubBot(k, hubFraction)) hubBefore++;
  if (isHubBot(i, hubFraction)) return { group: 'hub', groupIndex: hubBefore, cellKey: hubKeys[hubBefore % hubKeys.length]! };
  const gi = i - hubBefore;
  return { group: 'spread', groupIndex: gi, cellKey: spreadKeys[gi % spreadKeys.length]! };
}

export function parseFraction(raw: string | undefined): number {
  const f = Number(raw);
  if (raw === undefined || raw.startsWith('--') || !Number.isFinite(f) || f <= 0 || f >= 1) {
    throw new Error(`--mixed needs the hub fraction, a number strictly between 0 and 1 (e.g. --mixed 0.5), got ${String(raw)}`);
  }
  return f;
}

// ---------------------------------------------------------------- quests (--quests)

export const SOAK_QUEST_IDS = ['soakq_a', 'soakq_b', 'soakq_c'] as const;
export const SOAK_MEMBER_VAR = 'soakq_state';

export interface QuestPlan {
  questId: string;
  // The journal indexes this bot writes, ascending; the last one is its final stage.
  stages: number[];
  target: number;
  // A story (character) global, shared NAME across every bot on the same quest: only the
  // character-shadowing rule keeps their values apart, which is what the check is about.
  globalName: string;
  globalValue: number;
  memberValue: number;
}

// Bots cycle through the quest ids; bots on the same quest get distinct final stages
// (10, 20, 30 ... by their order on that quest), and every bot writes a unique value (1000+i)
// to the one shared NPC local, so any value a bot reads back that is not its own names
// exactly which other character it came from.
export function questPlan(i: number): QuestPlan {
  const questId = SOAK_QUEST_IDS[i % SOAK_QUEST_IDS.length]!;
  const rank = Math.floor(i / SOAK_QUEST_IDS.length);
  const target = 10 * (rank + 1);
  const stages = [target - 5, target].filter((s) => s > 0);
  return { questId, stages, target, globalName: `${questId}_stage`, globalValue: target, memberValue: 1000 + i };
}

// What one bot's character must hold afterwards, and what the server actually returned.
export interface QuestObserved {
  journal: Record<string, number>; // JournalSync.quests
  globals: Record<string, number>; // GlobalVarSync.globals
  member: number | undefined; // WorldCellState.memberVars[npc][SOAK_MEMBER_VAR] in its quest cell
}

export interface LeakReport {
  leaks: string[]; // a value that belongs to ANOTHER bot's character
  mismatches: string[]; // wrong or missing, but not attributable to another bot
}

// Compares what the server holds for bot `self` with what it wrote. `plans` is every bot's
// plan (indexed by bot number) so a foreign value can be attributed. Only soak-owned names are
// looked at: world globals (shared by design: [sharing] worldGlobals and the built-in weather
// set) and anything the soak did not write are excluded from the leak check.
export function detectLeaks(self: number, plans: QuestPlan[], obs: QuestObserved, worldGlobals: string[] = []): LeakReport {
  const me = plans[self]!;
  const out: LeakReport = { leaks: [], mismatches: [] };
  const world = new Set(worldGlobals.map((g) => g.toLowerCase()));
  const owners = (pick: (p: QuestPlan) => [string, number] | undefined, key: string, value: number): number[] =>
    plans.flatMap((p, k) => {
      if (k === self) return [];
      const kv = pick(p);
      return kv && kv[0] === key && kv[1] === value ? [k] : [];
    });
  const soakQuest = (q: string) => (SOAK_QUEST_IDS as readonly string[]).includes(q);

  // Journal: exactly its own quest at its own final stage, and no other soak quest at all.
  for (const [q, v] of Object.entries(obs.journal)) {
    if (!soakQuest(q)) continue;
    if (q === me.questId && v === me.target) continue;
    const from = owners((p) => [p.questId, p.target], q, v);
    if (q !== me.questId || from.length) out.leaks.push(`journal ${q}=${v} (own: ${me.questId}=${me.target}; written by bot ${from.length ? from.join(',') : '?'})`);
    else out.mismatches.push(`journal ${q}=${v}, expected ${me.target}`);
  }
  if (obs.journal[me.questId] === undefined) out.mismatches.push(`journal ${me.questId} missing, expected ${me.target}`);

  // Story globals: its own name at its own value; another quest's soak global is a leak.
  for (const [name, v] of Object.entries(obs.globals)) {
    if (world.has(name.toLowerCase())) continue;
    const isSoak = SOAK_QUEST_IDS.some((q) => name === `${q}_stage`);
    if (!isSoak) continue;
    if (name === me.globalName && v === me.globalValue) continue;
    const from = owners((p) => [p.globalName, p.globalValue], name, v);
    if (name !== me.globalName || from.length) out.leaks.push(`global ${name}=${v} (own: ${me.globalName}=${me.globalValue}; written by bot ${from.length ? from.join(',') : '?'})`);
    else out.mismatches.push(`global ${name}=${v}, expected ${me.globalValue}`);
  }
  if (!world.has(me.globalName.toLowerCase()) && obs.globals[me.globalName] === undefined) {
    out.mismatches.push(`global ${me.globalName} missing, expected ${me.globalValue}`);
  }

  // NPC local: one shared NPC, one shared var name, a different value per bot.
  if (obs.member === undefined) out.mismatches.push(`member ${SOAK_MEMBER_VAR} missing, expected ${me.memberValue}`);
  else if (obs.member !== me.memberValue) {
    const from = plans.flatMap((p, k) => (k !== self && p.memberValue === obs.member ? [k] : []));
    if (from.length) out.leaks.push(`member ${SOAK_MEMBER_VAR}=${obs.member} (own: ${me.memberValue}; written by bot ${from.join(',')})`);
    else out.mismatches.push(`member ${SOAK_MEMBER_VAR}=${obs.member}, expected ${me.memberValue}`);
  }
  return out;
}

// A live relay of soak quest state that reached a bot from someone else (journal and story
// globals are never relayed to other humans since OT3-51/113; member vars since OT3-113).
export function liveLeak(name: string, value: Record<string, unknown>, self: QuestPlan): string | null {
  if (name === 'JournalEntry') {
    const q = String(value['questId'] ?? '');
    if ((SOAK_QUEST_IDS as readonly string[]).includes(q) && !(q === self.questId && self.stages.includes(Number(value['index'])))) {
      return `live JournalEntry ${q}=${String(value['index'])}`;
    }
  } else if (name === 'GlobalVarUpdate') {
    const n = String(value['name'] ?? '');
    if (SOAK_QUEST_IDS.some((q) => n === `${q}_stage`) && !(n === self.globalName && Number(value['value']) === self.globalValue)) {
      return `live GlobalVarUpdate ${n}=${String(value['value'])}`;
    }
  } else if (name === 'MemberVarUpdate') {
    if (value['name'] === SOAK_MEMBER_VAR && Number(value['value']) !== self.memberValue) {
      return `live MemberVarUpdate ${SOAK_MEMBER_VAR}=${String(value['value'])}`;
    }
  }
  return null;
}

// Runs `fn` over 0..n-1 with at most `width` in flight; results come back in index order, so
// reports stay deterministic however the joins interleave.
export async function inBatches<T>(n: number, width: number, fn: (i: number) => Promise<T>, from = 0): Promise<T[]> {
  const out: T[] = [];
  for (let s = from; s < n; s += width) {
    const chunk = await Promise.all(Array.from({ length: Math.min(width, n - s) }, (_, k) => fn(s + k)));
    out.push(...chunk);
  }
  return out;
}

// ---------------------------------------------------------------- placement groups (--groups)

// OT3-699: named placements for --groups. Each is a list of exterior cell keys (bot j of a group
// stands in key j % length). The three towns are the hubs players actually crowd (one cell each:
// the town square); spread25 is 25 more towns and camps with NPCs (retail ESMs, NPC references
// per exterior cell), none closer than 3 cells (Chebyshev) to another or to a town, so each one is
// a separate 3x3 grid on the peer: the expensive, honest case. Interiors would be cheaper (one cell,
// not nine), so leaving them out errs on the side of more load.
export const GROUP_PRESETS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  seyda: ['-2,-9'], // Seyda Neen
  balmora: ['-3,-2'], // Balmora (the same cell as the hub steps)
  vivecfq: ['3,-10'], // Vivec, Foreign Quarter
  // The exteriors whose quest refs the isolation bots can act on (retail tables: 16, 8 and 7 refs of
  // Boethiah's shrine, the East Empire smugglers and the road to Dagoth Ur). Seyda Neen has 3.
  questcells: ['-9,4', '-22,17', '2,4'],
  // A lock (Uryn's door in Raven Rock, co_6 10), a body (the guard in the Greathall, bm_skaalattack 20) and hidden people
  // (Boethiah's shrine, da_boethiah 60), each only in the story of who did it: the towns' quests have none of the three.
  storycells: ['-25,19', 'Skaal Village, The Greathall', '-9,4'],
  spread25: [
    '-2,6', // Ald-ruhn
    '17,4', // Sadrith Mora
    '13,-8', // Molag Mar
    '-11,11', // Gnisis
    '-11,15', // Ald Velothi
    '15,-13', // Tel Branora
    '1,-13', // Ebonheart
    '-2,2', // Caldera
    '-3,12', // Maar Gan
    '-6,-5', // Hla Oad
    '-8,3', // Gnaar Mok
    '13,14', // Tel Mora
    '10,14', // Tel Vos
    '7,22', // Dagon Fel
    '6,-7', // Suran
    '-5,9', // Bal Isra
    '2,4', // Ghostgate
    '-20,25', // Skaal Village
    '-25,19', // Raven Rock
    '-22,17', // Fort Frostmoth
    '-1,18', // Valenvaryon
    '8,-12', // Bal Fell
    '4,-3', // Marandus
    '9,10', // Zainab Camp
    '13,-1', // Erabenimsun Camp
  ],
});

export interface PlacementGroup { name: string; count: number; keys: readonly string[] }

/** "seyda:40,balmora:35,vivecfq:25" -> the groups, in order. A name is a GROUP_PRESETS key. */
export function parseGroups(spec: string, presets: Readonly<Record<string, readonly string[]>> = GROUP_PRESETS): PlacementGroup[] {
  const out: PlacementGroup[] = [];
  for (const part of spec.split(',')) {
    const m = /^([a-z0-9_]+):(\d+)$/.exec(part.trim());
    if (!m) throw new Error(`--groups: "${part}" is not name:count (e.g. seyda:40,balmora:35)`);
    const keys = Object.hasOwn(presets, m[1]!) ? presets[m[1]!] : undefined;
    if (!keys) throw new Error(`--groups: unknown placement "${m[1]!}" (known: ${Object.keys(presets).join(', ')})`);
    const count = Number(m[2]);
    if (count < 1) throw new Error(`--groups: ${m[1]!} needs at least 1 bot`);
    if (out.some((g) => g.name === m[1])) throw new Error(`--groups: ${m[1]!} is named twice`);
    out.push({ name: m[1]!, count, keys });
  }
  if (!out.length) throw new Error('--groups: no groups');
  return out;
}

/** Which group bot i joins, and its index in that group. Interleaved by deficit (bot i goes to
 *  the group furthest below its share of the first i+1 bots; ties to the earlier group), so every
 *  prefix of the fleet -- the joins run in batches over a minute -- holds each group in
 *  proportion, and the totals are exactly the counts. */
export function assignGroups(groups: PlacementGroup[]): { group: number; groupIndex: number }[] {
  const n = groups.reduce((a, g) => a + g.count, 0);
  const taken = groups.map(() => 0);
  const out: { group: number; groupIndex: number }[] = [];
  for (let i = 0; i < n; i++) {
    let best = -1;
    let bestDeficit = -Infinity;
    for (let g = 0; g < groups.length; g++) {
      if (taken[g]! >= groups[g]!.count) continue;
      const deficit = (groups[g]!.count * (i + 1)) / n - taken[g]!;
      if (deficit > bestDeficit + 1e-9) { best = g; bestDeficit = deficit; }
    }
    out.push({ group: best, groupIndex: taken[best]!++ });
  }
  return out;
}

/** Exterior cells between two keys along the worse axis: under 3 = their 3x3 grids overlap. */
export function cellDistance(a: string, b: string): number {
  const [ax, ay] = a.split(',').map(Number) as [number, number];
  const [bx, by] = b.split(',').map(Number) as [number, number];
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

// ---------------------------------------------------------------- per-slot peer samples

/** One region's (peer slot's) figures from a /metrics scrape. Absent = not reported. */
export interface RegionSample { simReal?: number; frameP99?: number; held?: number; up?: number }

/** The per-region peer series and the event-loop p99 (ms) of a /metrics text. The soak samples
 *  these every 10 s so the verdict can judge each slot over time, not only at the end. */
export function peerRegions(text: string): { regions: Record<string, RegionSample>; loopP99Ms: number } {
  const regions: Record<string, RegionSample> = {};
  let loopP99Ms = NaN;
  const at = (r: string): RegionSample => (regions[r] ??= {});
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const sp = line.lastIndexOf(' ');
    if (sp < 0) continue;
    const key = line.slice(0, sp).trim();
    const v = Number(line.slice(sp + 1));
    if (!Number.isFinite(v)) continue;
    if (key === 'omwmp_event_loop_delay_p99_seconds') { loopP99Ms = v * 1000; continue; }
    const m = /^(omwmp_peer_[a-z_]+)\{(.*)\}$/.exec(key);
    if (!m) continue;
    const region = /(?:^|,)region="([^"]*)"/.exec(m[2]!)?.[1];
    if (region === undefined) continue;
    if (m[1] === 'omwmp_peer_sim_real_ratio') at(region).simReal = v;
    else if (m[1] === 'omwmp_peer_held_cells') at(region).held = v;
    else if (m[1] === 'omwmp_peer_up') at(region).up = v;
    else if (m[1] === 'omwmp_peer_frame_interval_ms' && /quantile="0\.99"/.test(m[2]!)) at(region).frameP99 = v;
  }
  return { regions, loopP99Ms };
}

// ---------------------------------------------------------------- people who look like players

/** What a browser client declares about its looks: PlayerAppearance, the pack that holds the clothes, PlayerEquipment. */
export interface Outfit { appearance: { race: string; head: string; hair: string; isMale: boolean; class: string }; worn: [slot: number, item: string][] }

const LOOKS: Outfit['appearance'][] = [
  { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', isMale: true, class: 'acrobat' },
  { race: 'breton', head: 'b_n_breton_f_head_01', hair: 'b_n_breton_f_hair_01', isMale: false, class: 'mage' },
  { race: 'argonian', head: 'b_n_argonian_m_head_01', hair: 'b_n_argonian_m_hair01', isMale: true, class: 'thief' },
];
// OpenMW's slots (inventorystore.hpp): 0 helmet, 1 cuirass, 2 greaves, 3 4 pauldrons, 5 6 gauntlets, 7 boots, 8 shirt, 9 pants, 16 right hand, 17 left.
const leather = 'netch_leather_';
const WORN: Outfit['worn'][] = [
  [[8, 'common_shirt_01'], [9, 'common_pants_01'], [7, 'common_shoes_01'], [16, 'steel dagger']],
  [[0, `${leather}helm`], [1, `${leather}cuirass`], [2, `${leather}greaves`], [3, `${leather}pauldron_left`], [4, `${leather}pauldron_right`],
    [5, `${leather}gauntlet_left`], [6, `${leather}gauntlet_right`], [7, `${leather}boots`], [16, 'iron longsword'], [17, `${leather}shield`]],
];

/** Bot i's looks: three races, half of them in clothes and half in full armour (--dressed). Retail item ids. */
export function outfit(i: number): Outfit {
  return { appearance: LOOKS[i % LOOKS.length]!, worn: WORN[i % WORN.length]! };
}
