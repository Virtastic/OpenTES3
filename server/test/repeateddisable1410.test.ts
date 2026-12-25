// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1410, the list behind it (docs/quest-audit/repeated-disables.md): THE SCRIPTS THAT WOULD HIDE SOMETHING AGAIN ON A
// NEW PAGE. The bridges of the Puzzle Canal (886) and Azura (1410) were two of them. Each is played with random lives; then
// one page goes on, and a new one starts with the world as it is stored and nothing in the script's memory. What the new one leaves
// different for good (hidden, shown, locked, given, a stage) must be a script whose memory the server keeps, or one
// whose difference was read and found harmless, with the reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT } from './esmfacts';
import { copyWorld, frame, newWorld, nextMove, parse, play, rng } from './scriptplay';

/** Lasting without its memory, and why that is no loss. */
const HARMLESS: Record<string, string> = {
  alen_note: 'the note was picked up: the character\'s own row says it is gone',
  oddrumorscript: 'as alen_note',
  wolfenderinnocent: 'shown again at a stage at which it is shown anyway; a dead one stays dead',
  glenmorilwitchcave: 'the witch appears again at stage 30, at which she is there',
  chargenclassnpc: 'only while a character is made; a finished one is sealed (OT3-724)',
  ignatiusscript: 'BotFix is given back with the other rooms\' locals: his machines are there again',
  therdon2script: 'Therdon\'s change is given back before the room (117): hidden only if it were lost',
  barassscript: 'the lamps of the chambers: right again at stage 100, or when the night begins again',
  colonyuryn: 'he walks his round again at CO_6a 40, and has ten more ebony in his own pack',
  sadrifight: 'the number of arrows in his own pack',
  colonybaro: 'CO_5 200, which would show him again, comes with his own death',
  colonywolfkill: 'over the dead wolf it can only write 50, and 50 or 60 is written',
  dilbornscript: 'a line in the journal of a quest that is over, after both have been killed',
};
const skip = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files';
type Scan = { scriptClasses: Record<string, { run: string; attachedTo?: string[]; analysis: Record<string, unknown> }>; clientLocals: Record<string, Record<string, string>>; quests: object; refEffects: object };

test('finding 1410: no script hides, locks or gives for good on a new page unless its memory is kept (script classes off)', { skip }, async () => {
  const sq = await import(join(ROOT, 'server', 'tools', 'scan-quests.mjs')) as { scan(f: string[]): Scan; load(f: string[]): { scripts: Map<string, string> } };
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  const { ContentTable, ownLocalScriptIds } = await import('../src/core/content-table');
  const { buildEffectTables } = await import('../src/phase/effectcheck');
  const list = defaultContentList(MW!), s = sq.scan(list), texts = sq.load(list).scripts;
  const table = ContentTable.defaults();
  table.effectTables = buildEffectTables(s.refEffects as never, s.quests as never);
  table.setClientLocalRefs(s.clientLocals);
  table.setScriptClasses(s.scriptClasses as never);
  const kept = new Set(ownLocalScriptIds(table.scriptClasses, table.scriptsToKeep()));
  const placed = new Set(Object.values(s.clientLocals).flatMap((x) => Object.values(x)));
  const ids = Object.entries(s.scriptClasses).filter(([id, c]) => c.run === 'client' && placed.has(id) && Array.isArray(c.analysis.actsFromZero)
    && /^\s*(?:"?[^"\n]+"?\s*->\s*)?disable\b/im.test(texts.get(id) ?? '')).map(([id]) => id);
  assert.ok(ids.length >= 48, `${ids.length} scripts`);
  console.log(`# ${ids.length} scripts: ${ids.join(' ')}`);
  const lasting = new Map<string, string>();
  for (const id of ids) {
    const script = parse(id, texts.get(id)!);
    for (let seed = 1; seed <= 120; seed++) {
      const r = rng(seed * 7919), w = newWorld(), own = new Map<string, number>();
      for (const [k] of script.asks) if (/getdistance/.test(k)) w.inputs.set(k.replace(/"/g, ''), 9999);
      frame(script, own, w);
      for (let i = 2 + Math.floor(r() * 14); i > 0; i--) play(script, own, w, nextMove(script, w, r, new Set()));
      const a = copyWorld(w), b = copyWorld(w), fresh = new Map<string, number>();
      a.entered = b.entered = true;
      for (let i = 0; i < 40; i++) { frame(script, own, a); frame(script, fresh, b); }
      const differs = (): string | undefined => {
        for (const [what, x, y, none] of [['shown', a.shown, b.shown, true], ['locked', a.locks, b.locks, 0], ['holds', a.items, b.items, 0], ['stage', a.journal, b.journal, 0]] as [string, Map<string, unknown>, Map<string, unknown>, unknown][]) {
          for (const k of new Set([...x.keys(), ...y.keys()])) if ((x.get(k) ?? none) !== (y.get(k) ?? none)) return `${what} ${k}: ${String(x.get(k) ?? none)} -> ${String(y.get(k) ?? none)}`;
        }
        return undefined;
      };
      if (!differs()) continue;
      for (let i = 0; i < 40; i++) { const m = nextMove(script, a, r, new Set()); play(script, own, a, m); play(script, fresh, b, m); }
      const d = differs();
      if (d) { lasting.set(id, d); break; }
    }
  }
  assert.deepEqual([...lasting].filter(([id]) => !kept.has(id) && !(id in HARMLESS)).map(([id, d]) => `${id}: ${d}`), [], 'forgotten, and never right again');
  for (const id of ['azuraend', 'tribend', 'colonychestmaryn', 'glenmorilravencave']) assert.ok(lasting.has(id) && kept.has(id), `${id}: would be a loss, and is kept`);
});
