// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 179 (generalising 178): a WORLD-class script's PlayGroup/LoopGroup or its write to
// another object's local ("ref".var) never reaches a client. On retail, every world-class script that
// writes a member some CLIENT-class script reads must itself run on the client (or be listed here as
// cosmetic / covered). Fails before: frelenecelldoor, bardoor1script, hircinechestscript and
// bill_gts_cursed_chest were world class with client-class readers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
// @ts-expect-error plain ESM tool, no types
import { scan, load, memberWritesOf, talkLocals, analyzeScript } from '../tools/scan-quests.mjs';
import { ContentTable } from '../src/core/content-table';

const MW = process.env.OMW_MWDATA ?? new URL('../../play/mwdata', import.meta.url).pathname;
const FILES = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => `${MW}/${f}`);
// World-class PlayGroup/LoopGroup users that stay on the peer: cosmetic (finding 178's audit).
const COSMETIC_ANIM = new Set(['drowned', 'sprigganeffect']);
const strip = (l: string) => l.replace(/;.*$/, '').trim().toLowerCase();

test('finding 179 on retail: no world-class script feeds a client-class reader or animates for nobody', { skip: !FILES.every(existsSync) && 'retail ESMs absent' }, () => {
  const { scriptClasses: cls } = scan(FILES) as { scriptClasses: Record<string, { run: string; attachedTo?: string[] }> };
  const db = load(FILES) as { scripts: Map<string, string> };
  // object id -> the run classes of the scripts attached to it
  const runsOn = new Map<string, string[]>();
  for (const [id, e] of Object.entries(cls)) for (const o of e.attachedTo ?? []) (runsOn.get(o) ?? runsOn.set(o, []).get(o)!).push(e.run);
  const bad: string[] = [];
  for (const [id, text] of db.scripts) {
    if (cls[id]?.run !== 'world') continue;
    const own = cls[id]!.attachedTo ?? [];
    for (const [obj, v] of memberWritesOf(text) as [string, string][]) {
      if (own.includes(obj)) continue;
      if ((runsOn.get(obj) ?? []).includes('client')) bad.push(`${id} writes ${obj}.${v} (a client-class reader)`);
    }
    if (!COSMETIC_ANIM.has(id) && text.split(/\r?\n/).some((l) => /\b(playgroup|loopgroup)\b/.test(strip(l)))) bad.push(`${id} animates on the peer only`);
    // Finding 725: a loop the peer starts is passed on once, and an engine drops one 2000 units away for good.
    if (text.split(/\r?\n/).some((l) => /\bplayloopsound/.test(strip(l)))) bad.push(`${id} loops a sound on the peer only`);
  }
  assert.deepEqual(bad, []);
  assert.equal(cls.sound_flies?.run, 'both', 'the flies on 192 corpses (finding 725)');
  for (const id of ['frelenecelldoor', 'bardoor1script', 'hircinechestscript', 'bill_gts_cursed_chest']) assert.equal(cls[id]?.run, 'client', id);
});

// OT3-1063 finding 182 (the inverse of 179, finding 181's lead): a WORLD-class script that READS the
// local of an object carrying a CLIENT-class script sees only the peer's copy, which the client never
// writes. weatherpowerscript (TR_ShowPower) read act_dwe_powerbox00.PowerOn and kept the placed
// coherer disabled. The fab_cent trio stays (finding 181's verdict: a client-class kill would hit
// shared actors).
const PEER_READS_OK = new Set(['fab_cent_attack', 'cent_fab_attack', 'fab_cent_fight_die']);
test('finding 182 on retail: no world-class script reads a client-class object\'s local', { skip: !FILES.every(existsSync) && 'retail ESMs absent' }, () => {
  const { scriptClasses: cls } = scan(FILES) as { scriptClasses: Record<string, { run: string; attachedTo?: string[] }> };
  const db = load(FILES) as { scripts: Map<string, string> };
  const clientObj = new Set<string>();
  for (const e of Object.values(cls)) if (e.run === 'client') for (const o of e.attachedTo ?? []) clientObj.add(o);
  const bad: string[] = [];
  for (const [id, text] of db.scripts) {
    if (cls[id]?.run !== 'world' || PEER_READS_OK.has(id)) continue;
    const own = cls[id]!.attachedTo ?? [];
    for (const l of text.split(/\r?\n/).map(strip)) {
      for (const m of l.matchAll(/(?:"([^"]+)"|\b([a-z_][\w']*))\.([a-z_]\w*)/g)) {
        const o = m[1] ?? m[2]!;
        if (!own.includes(o) && clientObj.has(o)) bad.push(`${id} reads ${o}.${m[3]}`);
      }
    }
  }
  assert.ok(bad.length === 0, `world scripts reading client-class locals: ${[...new Set(bad)].join('; ')}`);
  assert.equal(cls.weatherpowerscript?.run, 'client');
});

// Finding 724: a WORLD-class script that keeps a local for its own actor's LINES. The line is judged in the
// player's engine, where such a value came a second late, stood still for a character once filed as theirs
// (Galms Seles's shells fell the same way at every bet of the same stake) and, set on the script's first
// frame, never came at all (the dancers of Desele's House, Baren Alen's land deed).
const SPOKEN_OK = /^(?:mehramiloscript)$/; // the walk to the back of the library ends on the peer, which says so once
test('finding 724 on retail: no world-class script keeps a local that its own actor\'s lines ask about', { skip: !FILES.every(existsSync) && 'retail ESMs absent' }, () => {
  const { scriptClasses: cls } = scan(FILES) as { scriptClasses: Record<string, { run: string; why: string[]; attachedTo?: string[] }> };
  const db = load(FILES) as { scripts: Map<string, string>; dials: Map<string, { infos: Map<string, { actor?: string; result?: string; conds: { type: string; name: string }[] }> }> };
  const asked = new Map<string, Set<string | undefined>>();
  for (const d of db.dials.values()) for (const i of d.infos.values()) for (const c of i.conds) {
    if (c.type === '3' || c.type === 'C') (asked.get(c.name) ?? asked.set(c.name, new Set()).get(c.name)!).add(i.actor);
  }
  const bad: string[] = [];
  for (const [id, text] of db.scripts) {
    const c = cls[id];
    if (c?.run !== 'world' || c.why.includes('day-counter') || SPOKEN_OK.test(id)) continue;
    for (const m of text.matchAll(/^\s*set\s+"?([a-z_]\w*)"?\s+to\b/gim)) {
      const by = asked.get(m[1]!.toLowerCase());
      if (by && (by.has(undefined) || (c.attachedTo ?? []).some((o) => by.has(o)))) bad.push(`${id}.${m[1]}`);
    }
  }
  assert.deepEqual([...new Set(bad)], []);
  for (const id of ['galmsscript', 'dancinggirlscript', 'barenalenscript', 'scampscript']) assert.equal(cls[id]?.run, 'client', id);
  // Finding 726: nor does one act on a local that a line sets (a freed prisoner's Disable was the world's).
  const said = new Map<string, Set<string>>(); // local -> its speakers, '' for a line that names none
  for (const d of db.dials.values()) for (const i of d.infos.values()) for (const m of (i.result ?? '').matchAll(/(?:^|\n)\s*set\s+([a-z_]\w*)\s+to\b/gi)) {
    const k = m[1]!.toLowerCase();
    (said.get(k) ?? said.set(k, new Set()).get(k)!).add(i.actor?.toLowerCase() ?? '');
  }
  assert.ok(said.get('prisonerfreed')?.has(''), 'the line that frees a prisoner names no speaker');
  const acts: string[] = [];
  for (const [id, text] of db.scripts) {
    const c = cls[id];
    if (c?.run !== 'world' || !c.attachedTo?.length) continue;
    const own = new Set([...text.matchAll(/^\s*(?:short|long|float)\s+(\w+)/gim)].map((m) => m[1]!.toLowerCase()));
    for (const l of text.split(/\r?\n/).map(strip)) if (/^(else)?if\b/.test(l)) for (const w of l.match(/[a-z_]\w*/g) ?? []) {
      const by = own.has(w) ? said.get(w) : undefined;
      if (by && (by.has('') || c.attachedTo.some((o) => by.has(o)))) acts.push(`${id}.${w}`);
    }
  }
  assert.deepEqual([...new Set(acts)], []);
});

// Finding 727: the one note a script of the peer's makes for its actor's lines, that no line and no other script can
// set, is Mehra Milo's walk. The server files it for everybody; before, for whoever had just talked to her.
test('finding 727 on retail: only Mehra Milo\'s script notes something for her lines that nobody\'s word can set', { skip: !FILES.every(existsSync) && 'retail ESMs absent' }, () => {
  const { scriptClasses: cls } = scan(FILES) as { scriptClasses: Record<string, { run: string; why: string[]; analysis?: object }> };
  assert.deepEqual(Object.keys(cls).filter((id) => cls[id]!.why.includes('self-kept')), ['mehramiloscript']);
  assert.equal(cls.mehramiloscript?.run, 'world');
  const table = ContentTable.defaults();
  table.setScriptClasses(cls);
  assert.equal(table.selfKeptScript('MehraMiloScript'), true);
  assert.equal(table.selfKeptScript('thendasTravel'), false, 'no line asks about her');
});

test('finding 724: only a script that does nothing else moves, never one that watches the actor itself', () => {
  const locals = (text: string) => talkLocals(text, analyzeScript(text, new Set(['day', 'story']))) as string[];
  assert.deepEqual(locals('begin a\nshort gamble\nset gamble to Random, 100\nend'), ['gamble']);
  assert.deepEqual(locals('begin a\nshort has\nif ( GetItemCount "deed" > 0 )\n\tset has to 1\nendif\nend'), ['has']);
  for (const [why, body] of Object.entries({
    ai: 'if ( GetAIPackageDone == 1 )\nset x to 1\nendif', health: 'if ( GetHealth < 10 )\nset x to 1\nendif',
    death: 'if ( OnDeath == 1 )\nset x to 1\nendif', cell: 'if ( CellChanged == 1 )\nset x to 1\nendif',
    clock: 'if ( Day != x )\nset x to Day\nendif', story: 'set story to 1\nset x to 1', acts: 'set x to 1\nAiWander 0 0 0',
    other: 'if ( "somebody"->GetItemCount "deed" > 0 )\nset x to 1\nendif',
  })) assert.deepEqual(locals(`begin a\nshort x\n${body}\nend`), [], why);
});
