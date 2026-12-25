// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// TWO DIFFERENT QUESTS, ONE PERSON (OT3-1063): the pairs in which one player's quest needs somebody (to talk, to kill, to lead, to touch) whom
// another quest kills, hides, moves, leads away, gives something or takes it from, sets fighting, or locks. From the retail plans (whom a step needs,
// whom it kills) and the phase tables (what a stage does to whom). Not a test file: questclash.test.ts plays the pairs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plan, Step } from '../bots/questmodel';

const lc = (s: unknown): string => String(s ?? '').toLowerCase();
export type How = 'dead' | 'hidden' | 'shown' | 'moved' | 'led' | 'given' | 'fights' | 'locked';
const HOW: Record<string, How> = { kill: 'dead', disable: 'hidden', enable: 'shown', move: 'moved', aitravel: 'moved', aifollow: 'led', aiescort: 'led', additem: 'given', removeitem: 'given', startcombat: 'fights', resurrect: 'shown', lock: 'locked', unlock: 'locked' };
/** `one` needs `who` at its step `at`; `other` does `how` to them at its step `by`. */
export type Clash = { one: string; other: string; who: string; at: number; by: number; how: How; need: 'talk' | 'kill' | 'lead' | 'touch' };
const questOf = (p: Plan): string => lc(p.quest ?? p.id);

/** Whom each step of a plan needs. */
export function needs(plan: Plan): Map<string, { at: number; need: Clash['need'] }> {
  const out = new Map<string, { at: number; need: Clash['need'] }>();
  const add = (id: unknown, at: number, need: Clash['need']): void => { const k = lc(id); if (k && k !== 'player' && !out.has(k)) out.set(k, { at, need }); };
  plan.steps.forEach((s: Step & Record<string, unknown>, i) => {
    if (s.act === 'talk') add(s.npc, i, 'talk'); else if (s.act === 'kill') add(s.npc, i, 'kill');
    const r = s['reach'] as { npc?: string; touch?: boolean; strike?: unknown } | undefined;
    if (r?.npc) add(r.npc, i, r.strike ? 'kill' : 'touch');
    if (s['beside']) add(s['beside'], i, 'talk');
    if (s.follower) add(s.follower, i, 'lead');
    for (const e of (s.seams ?? []) as Record<string, unknown>[]) if (e['k'] === 'dead') add(e['npc'], i, 'kill'); else if (e['k'] === 'talk') add(e['npc'], i, 'talk'); else if (e['k'] === 'led') add(e['npc'], i, 'lead'); else if (e['k'] === 'put') add(e['npc'], i, 'touch');
  });
  return out;
}

/** What a plan does to whom, with the first step after which it is done. */
export function changes(plan: Plan, stages: Record<string, { op: string; target: string }[]>): Map<string, { by: number; how: How }[]> {
  const out = new Map<string, { by: number; how: How }[]>();
  const add = (id: unknown, by: number, how: How): void => { const k = lc(id), l = out.get(k) ?? out.set(k, []).get(k)!; if (k && k !== 'player' && !l.some((x) => x.how === how)) l.push({ by, how }); };
  plan.steps.forEach((s: Step & Record<string, unknown>, i) => {
    if (s.act === 'kill') { add(s.npc, i, 'dead'); if (s.then) add(s.then, i, 'dead'); }
    for (const v of (s['falls'] ?? []) as { npc: string }[]) add(v.npc, i, 'dead');
    for (const e of (s.seams ?? []) as Record<string, unknown>[]) if (e['k'] === 'dead') add(e['npc'], i, 'dead');
    if (s.stage !== undefined) for (const e of stages[`${questOf(plan)}:${s.stage}`] ?? []) if (HOW[e.op]) add(e.target, i, HOW[e.op]!);
  });
  return out;
}

export function clashes(plans: Plan[], tables: string): Clash[] {
  const { stages } = JSON.parse(readFileSync(join(tables, 'phase-ref-effects.json'), 'utf8')) as { stages: Record<string, { op: string; target: string }[]> };
  const wanted = new Map(plans.map((p) => [p, needs(p)])), done = new Map(plans.map((p) => [p, changes(p, stages)])), out: Clash[] = [];
  for (const one of plans) for (const other of plans) {
    if (questOf(one) === questOf(other)) continue;
    for (const [who, n] of wanted.get(one)!) for (const c of done.get(other)!.get(who) ?? []) out.push({ one: one.id, other: other.id, who, at: n.at, by: c.by, how: c.how, need: n.need });
  }
  return out;
}
