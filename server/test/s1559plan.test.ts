// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 129/130: s1559 plays MG_ReturnBook's chest ending for one friend. This pins,
// without a browser, the scenario's shape and, on the retail masters (skipped without them), the
// chest script, the chest and both NPCs where the scenario stands, and the two INFOs it expects
// from Edwinna, in the order the dialogue picks them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1559-returnbook-chest-ending-own.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));

test('s1559: one scenario of that id, script classes on, a relog, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1559-/.test(f)), ['s1559-returnbook-chest-ending-own.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /export const serverRules = SCRIPT_CLASSES_RULES/);
  srcMatch(s, /chest:put:\$\{BOOK\}/);
  srcMatch(s, /relogFresh\(/);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1559 \| s1559-returnbook-chest-ending-own\.mjs \|/m);
});

test('s1559 on the retail masters: the chest script, the refs, Edwinna\'s two answers in order', { skip: skip || (MW ? false : 'no retail masters under play/mwdata') }, async () => {
  const sc = await import(FILE as string) as { QUEST: string; BOOK: string; CHEST: string; EDWINNA: string; SIRILONWE: string; TOPIC: string;
    INFO: { returned: string; likeISaid: string }; ALDRUHN: string; VIVEC: string; BEFORE: [string, number][] };
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    scripts: Map<string, string>; attached: Map<string, string[]>; refsById: Map<string, { refKey: string; cell: string }[]>;
    dials: Map<string, { infos: Map<string, { actor: string; result: string; conds: { name: string; value: number; fn: string }[] }> }> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const db = load(defaultContentList(MW!));
  const s = String(db.scripts.get('sirilonwechest'));
  srcMatch(s, /GetItemCount "BookSkill_Heavy Armor3" > 0/i);
  srcMatch(s, /Set "edwinna elbert"\.bookInBox to 1/i);
  assert.equal(sc.BOOK, 'bookskill_heavy armor3');
  assert.deepEqual(db.attached.get('sirilonwechest'), [sc.CHEST]);
  const cells = (id: string) => (db.refsById.get(id) ?? []).map((r) => r.cell);
  assert.deepEqual(cells(sc.CHEST), [sc.VIVEC.toLowerCase()]);
  assert.deepEqual(cells(sc.SIRILONWE), [sc.VIVEC.toLowerCase()]);
  assert.deepEqual(cells(sc.EDWINNA), [sc.ALDRUHN.toLowerCase()]);
  const dial = db.dials.get(sc.TOPIC);
  assert.ok(dial, `no DIAL ${sc.TOPIC}`);
  const ids = [...dial.infos.keys()];
  const ret = dial.infos.get(sc.INFO.returned)!, like = dial.infos.get(sc.INFO.likeISaid)!;
  assert.equal(ret?.actor, sc.EDWINNA);
  assert.equal(like?.actor, sc.EDWINNA);
  assert.ok(ret.conds.some((c) => c.name === 'bookinbox' && c.value === 1), JSON.stringify(ret.conds));
  assert.ok(ret.conds.some((c) => c.name === sc.QUEST && c.value === 10), JSON.stringify(ret.conds));
  srcMatch(ret.result, /Journal MG_ReturnBook 100/i);
  assert.ok(like.conds.some((c) => c.name === sc.QUEST && c.value === 10) && !like.conds.some((c) => c.name === 'bookinbox'), JSON.stringify(like.conds));
  assert.ok(ids.indexOf(sc.INFO.returned) < ids.indexOf(sc.INFO.likeISaid), 'the chest ending must come before "Like I said" in the list');
  // Every quest the seam writes has that stage.
  for (const [q] of sc.BEFORE) assert.ok(db.dials.has(q), `no quest ${q}`);
  assert.ok([...db.dials.get(sc.QUEST)!.infos.values()].length >= 3);
});
