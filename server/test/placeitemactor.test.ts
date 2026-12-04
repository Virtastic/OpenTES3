// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 146 (OT3-1615): a script's PlaceItem / PlaceItemCell of an ACTOR on a client.
// s1556 (proof f694ab05) saw no fabricant ask from either friend in 120 s: sotha_machine1 makes its
// fabricant with PlaceItemCell, which (unlike PlaceAt) built a local AI-off statue on the client
// while the sim peer held the dome, and never asked the holder. Pinned here: both opcodes route an
// actor record through the "spawn" script note, as PlaceAt does, and (retail masters, skipped
// without them) every retail PlaceItem/PlaceItemCell of an actor record is one of the known rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const SRC = join(ROOT, 'openmw', 'apps', 'openmw', 'mwscript', 'transformationextensions.cpp');
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Tribunal.esm')));

/** The body of `class <name>` up to the next class at the same indent. */
function classBody(src: string, name: string): string {
  const at = src.indexOf(`class ${name} `);
  assert.ok(at >= 0, `${name} not found`);
  const next = src.indexOf('\n        class ', at + 10);
  const tmpl = src.indexOf('\n        template ', at + 10);
  const end = Math.min(...[next, tmpl].filter((i) => i > 0));
  return src.slice(at, end);
}

test('finding 146: PlaceItemCell and PlaceItem route an actor to the holder on a client, never a local statue',
  existsSync(SRC) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
    const src = readFileSync(SRC, 'utf8');
    const helper = src.slice(src.indexOf('static bool placeActorThroughHolder'));
    assert.ok(src.includes('static bool placeActorThroughHolder'), 'no actor routing helper');
    assert.match(helper.slice(0, 800), /isActor\(\)\s*\|\|\s*MWMP::localSpawnsEnabled\(\)\)\s*return false;/);
    assert.match(helper.slice(0, 800), /recordScriptNote\(\{\s*"spawn"/);
    for (const op of ['OpPlaceItemCell', 'OpPlaceItem']) {
      const body = classBody(src, op);
      const route = body.indexOf('placeActorThroughHolder(');
      const place = body.indexOf('placeObject(');
      assert.ok(route > 0, `${op} never routes an actor to the holder`);
      assert.ok(route < place, `${op} places locally before routing`);
      assert.match(body.slice(route, place), /return;/, `${op} still places after routing`);
    }
  });

test('finding 146 on the retail masters: the actor PlaceItem rows are the machine and the werewolf statues',
  MW ? {} : { skip: 'no retail Tribunal.esm under play/mwdata' }, async () => {
    const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (f: string[]) => {
      scripts: Map<string, string>; actorIds: Set<string> } };
    const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
    const db = load(defaultContentList(MW!));
    const rows = new Set<string>();
    for (const [name, text] of db.scripts) {
      for (const line of text.split(/\r?\n/)) {
        const m = /^\s*placeitem(?:cell)?\s*,?\s*"?([^"\s,]+)"?/i.exec(line.split(';')[0] ?? '');
        const id = m?.[1]?.toLowerCase();
        if (id && db.actorIds.has(id)) rows.add(`${name.toLowerCase()}:${id}`);
      }
    }
    assert.deepEqual([...rows].sort(), ['sotha_machine1:fabricant_machine_1', 'werestatue1script:bm_werewolf_maze1',
      'werestatue2script:bm_werewolf_maze1']);
  });
