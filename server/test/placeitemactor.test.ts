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
import { srcMatch } from './srcassert';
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
    srcMatch(helper.slice(0, 800), /holderActorRecord\(ptr, itemID\);\s*if \(!actorId\)\s*return false;/);
    srcMatch(helper.slice(0, 800), /recordScriptNote\(\{\s*"spawn"/);
    for (const op of ['OpPlaceItemCell', 'OpPlaceItem']) {
      const body = classBody(src, op);
      const route = body.indexOf('placeActorThroughHolder(');
      const place = body.indexOf('placeObject(');
      assert.ok(route > 0, `${op} never routes an actor to the holder`);
      assert.ok(route < place, `${op} places locally before routing`);
      srcMatch(body.slice(route, place), /return;/, `${op} still places after routing`);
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

// Finding 180: a LEVELLED CREATURE list is no actor to isActor(), so fab_cent_fight_watch's two
// PlaceItem "in_dwe_all_tribunal" (Bamz-Amschend, Hearthfire Hall, TR_Bamz) built the list on the
// client: its creature a local AI-off statue nobody else saw, lost at relog with fight_state 3 kept.
test('finding 180: a levelled creature list placed by a script is rolled and routed to the holder',
  existsSync(SRC) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
    const src = readFileSync(SRC, 'utf8');
    const at = src.indexOf('static std::optional<ESM::RefId> holderActorRecord');
    assert.ok(at >= 0, 'no holderActorRecord');
    const helper = src.slice(at, at + 1300);
    srcMatch(helper, /!MWMP::isClient\(\)\)\s*return std::nullopt;/); // finding 889: not localSpawnsEnabled()
    srcMatch(helper, /isActor\(\)\)\s*return itemID;/);
    srcMatch(helper, /ESM::CreatureLevList::sRecordId/);
    srcMatch(helper, /getLevelledItem\(/);
    const placeAt = classBody(src, 'OpPlaceAt');
    srcMatch(placeAt, /holderActorRecord\(ref\.getPtr\(\), itemID\)/, 'PlaceAt* still asks isActor() alone');
  });

test('finding 180 on the retail masters: the only levelled-list placement is the Bamz-Amschend fight',
  MW ? {} : { skip: 'no retail Tribunal.esm under play/mwdata' }, async () => {
    const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
      readRecords: (p: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string;
      sub: (r: { subs: [string, Buffer][] }, n: string) => Buffer | undefined };
    const levc = new Set<string>(); const scripts: string[] = [];
    for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) {
      for (const r of readRecords(join(MW!, f))) {
        if (r.type === 'LEVC') levc.add(zstr(sub(r, 'NAME')).toLowerCase());
        if (r.type === 'SCPT') scripts.push(zstr(sub(r, 'SCTX')));
      }
    }
    const rows = new Set<string>();
    for (const text of scripts) {
      const name = /^\s*begin\s+(\S+)/i.exec(text)?.[1]?.toLowerCase();
      for (const line of text.split(/\r?\n/)) {
        const m = /^\s*(?:"[^"]*"\s*->\s*)?place(?:item(?:cell)?|atpc|atme|at)\s*,?\s*"?([^"\s,]+)"?/i.exec(line.split(';')[0] ?? '');
        const id = m?.[1]?.toLowerCase();
        if (id && levc.has(id)) rows.add(`${name}:${id}`);
      }
    }
    assert.deepEqual([...rows].sort(), ['fab_cent_fight_watch:in_dwe_all_tribunal']);
  });
