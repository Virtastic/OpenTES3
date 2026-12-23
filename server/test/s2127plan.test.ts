// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// What s2127 (finding 1285, your own stronghold while a friend leads) stands on, read from the game files and from the
// scenario: a wrong id or a wrong order fails here in a second, not after a run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STRONGHOLDS } from '../src/plugins/builtin/strongholds';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's2127-your-stronghold-while-a-friend-leads.mjs');
const src = existsSync(FILE) ? readFileSync(FILE, 'utf8') : '';
const noScen = src ? false : 'wasm-build/ is not in this build context';
const one = (re: RegExp): string => { const m = re.exec(src); assert.ok(m, `${re} is not in the scenario`); return m[1]!; };

test('s2127: the wall, the door and the merchant are where the scenario looks, and stand for a finished manor only', { skip: noScen || (MW ? false : 'no retail Data Files') }, async () => {
  const f = await morrowind();
  const site = one(/SITE = \{ cell: '([^']+)'/), hall = one(/HALL = \{ name: '([^']+)'/);
  const here = (cell: string, id: string) => f.refs.filter((r) => r.cell.toLowerCase() === cell.toLowerCase() && r.id.toLowerCase() === id).length;
  assert.ok(here(site, one(/WALL = '([^']+)'/)) > 0, 'the wall');
  assert.equal(here(site, one(/DOOR = '([^']+)'/)), 1, 'the street door');
  assert.ok(here(site, one(/GROUND = '([^']+)'/)) > 0, 'the rock B goes in from');
  assert.equal(here(hall, one(/STAFF = '([^']+)'/)), 1, 'the merchant');
  assert.ok(here(hall, one(/HALL = .*via: '([^']+)'/)) > 0, 'a door in the hall');
  assert.ok(STRONGHOLDS.some((s) => s.site === site && s.cell.test(hall)), 'the site and the hall are one stronghold');
  const built = Number(one(/BUILT = (\d+)/));
  for (const [script, re] of [['strong1', /if \( Stronghold > (\d+) \)/i], ['strong1_complete', /if \( Stronghold < (\d+) \)/i], ['strongholdservices', /if \( Stronghold < (\d+) \)/i]] as const) {
    const m = re.exec(f.scripts.get(script) ?? '');
    assert.ok(m, `${script} reads the stage`);
    assert.ok(built > Number(m[1]) && Number(m[1]) >= 0, `${script}: stage ${built} shows it`);
  }
});

test('s2127: A is seen at home before the party, and B is the one who invites', { skip: noScen }, () => {
  const at = (s: string): number => { const i = src.indexOf(s); assert.ok(i > 0, `${s} is not in the scenario`); return i; };
  assert.ok(at('await comes(ctx, a, rec, true); await comes(ctx, b, rec, false)') < at("partyUp(ctx, b, [[a, 'own-a']])"));
  assert.ok(at('await ctx.sleep(15_000); // B') < at("partyUp(ctx, b, [[a, 'own-a']])"), 'the server must know the bare ground before the party');
  assert.ok(at("partyUp(ctx, b, [[a, 'own-a']])") < at('a.waitFor(follows'));
});
