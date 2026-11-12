// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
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
