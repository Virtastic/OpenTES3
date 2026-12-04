// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1466: s1344 leaves the Huntsman's Hall for Caius's house by PositionCell after Karstaag and
// A's aspect are dead, when the hall has no standing actor (27d39a14: "no standing actor in ...
// huntsman's hall to run a PositionCell on"). The line runs on a static ref of the hall instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { join } from 'node:path';
import { MW, shape, skipRetail, skipUnless } from './tmaplan';

const FILE = 's1344-hircine-aspect-friend-helps.mjs';

test('s1344: both moves out of the hall run on the hall\'s own ref, not on a standing actor (OT3-1466)', { skip: skipUnless(FILE) }, () => {
  const s = shape(FILE);
  srcMatch(s, /goTo\(ctx, a, CAIUS_HOUSE, [^)]*\{ via: HALL_VIA \}\)/);
  srcMatch(s, /goTo\(ctx, b, CAIUS_HOUSE, [^)]*\{ via: HALL_VIA, i: 1 \}\)/);
});

test('s1344 on the retail masters: HALL_VIA is one ref of the hall', { skip: skipRetail(FILE) }, async () => {
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (p: string) => Iterable<{ type: string; subs: [string, Buffer][] }>;
    zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined;
  };
  const m = await import(`../../wasm-build/mp-scenarios/${FILE}` as string) as { HALL: string; HALL_VIA: string };
  let n = 0;
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) {
    for (const r of readRecords(join(MW!, f))) {
      if (r.type !== 'CELL' || zstr(sub(r, 'NAME')).toLowerCase() !== m.HALL.toLowerCase()) continue;
      let inRef = false;
      for (const [k, v] of r.subs) {
        if (k === 'FRMR') inRef = true;
        else if (inRef && k === 'NAME' && zstr(v).toLowerCase() === m.HALL_VIA) n++;
      }
    }
  }
  assert.equal(n, 1, `${m.HALL_VIA} refs in ${m.HALL}`);
});
