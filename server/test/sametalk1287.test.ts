// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1287: THE REST CAN ONLY BE SAID IN THE SAME TALK. Sinyaramen takes the potion (VA_VampChild 70) and talks
// on; whoever comes to him at 70 hears "I will not speak with your kind" and nothing else. Mastrius at VA_VampCurse 20 has no
// greeting of his own: the general one against vampires ends the talk. Party credit put a friend of the clan there. Over the
// retail files, with the engine's own filters (tools/dialogue-filter.mjs): every such stage of the vampires' quests is the
// friend's own to take. Skipped without the retail ESMs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './sideplan';
import { storySkip } from './storyreplay';

const low = (s: unknown): string => String(s ?? '').toLowerCase();
const bare = (s: unknown): string => String(s ?? '').replace(/;.*/g, '');
const writes = (i: { result?: string }): [string, number][] => [...bare(i.result).matchAll(/journal\s*,?\s*"?([\w'-]+)"?\s*,?\s*(\d+)/gi)].map((m) => [low(m[1]), Number(m[2])]);

/* eslint-disable @typescript-eslint/no-explicit-any */
test('finding 1287: a stage after which the speaker sends every vampire away is never credited', { skip: storySkip() }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any;
  const { scan } = await import('../tools/scan-quests.mjs' as string) as any;
  const { loadDialogue, answer } = await import('../tools/dialogue-filter.mjs' as string) as any;
  const { decodeCond, compare, satisfying } = await import('../tools/quest-plans.mjs' as string) as any;
  const files = defaultContentList(MW!), t = scan(files), db = loadDialogue(files);
  const cells = new Map<string, string>();
  for (const p of db.placed.values()) if (p.cell && !cells.has(p.id)) cells.set(p.id, p.cell);
  const lines: { who: string; topic: string; w: [string, number][]; j: { q: string; cmp: string; n: number }[]; asks: boolean; ends: boolean; clan?: number }[] = [];
  for (const d of db.dials.values()) for (const i of d.infos.values()) {
    if (!i.actor || !writes(i).length) continue;
    const c = (i.conds ?? []).map(decodeCond);
    lines.push({ who: low(i.actor), topic: low(d.id), w: writes(i), ends: /goodbye/i.test(bare(i.result)), asks: c.some((x: any) => x.kind === 'func' && x.fn === 50),
      j: c.filter((x: any) => x.kind === 'journal').map((x: any) => ({ q: low(x.name), cmp: x.cmp, n: x.value })), clan: c.find((x: any) => low(x.name) === 'vampclan')?.value });
  }
  assert.ok(lines.length > 1000 && lines.some((l) => l.j.length > 0 && l.asks), 'the filters are read');
  const found: string[] = [], open: string[] = [];
  for (const l of lines) for (const [q, at] of l.ends ? [] : l.w) {
    if (!q.startsWith('va_')) continue;
    const on = lines.some((n) => n.who === l.who && !n.topic.startsWith('greeting') && !n.asks && n.w.some(([q2, s]) => q2 === q && s > at)
      && n.j.some((x) => x.q === q) && n.j.every((x) => x.q !== q || compare(at, x.cmp, x.n)));
    if (!on) continue;
    const journal: Record<string, number> = { [q]: at };
    for (const x of l.j) if (x.q !== q) journal[x.q] = satisfying(x.cmp, x.n) ?? 0;
    const clans = l.clan !== undefined ? [l.clan] : [1, 2, 3];
    const refused = clans.every((vampclan) => {
      const g = answer(db, { npc: l.who, topic: 'greeting', cell: cells.get(l.who), state: { journal, items: {}, dead: {}, globals: { pcvampire: 1, vampclan }, funcs: { PCVampire: 1 }, disposition: 100 } });
      return !g.info || /goodbye|startcombat/i.test(bare(g.result));
    });
    if (!refused) continue;
    const row = t.quests[q], key = `${q} ${at}`;
    found.push(key);
    if (![...(row.journey ?? []), ...(row.body ?? []), ...(row.choices ?? []).flat()].includes(at)) open.push(key);
  }
  for (const k of ['va_vampchild 70', 'va_vampcurse 20']) assert.ok(found.includes(k), `${k}: the talk is refused (${found.join(', ')})`);
  assert.deepEqual([...new Set(open)], [], 'credited, a friend stands before a closed door');
});
