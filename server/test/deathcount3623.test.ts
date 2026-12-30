// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3623: /deathcount tried once from end to end, on a made-up character: Huleeya counts as dead for them, so Caius sends them away for good.
// Staff take the count off at the desk; the character signs in again, and what the page is told no longer fits Caius's lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error plain JS tool, no types
import * as esm from '../tools/esm-reader.mjs';
import { desk } from './desk';
import type { TestClient } from './helpers';

const { readRecords, sub, zstr } = esm as { readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }>; sub(r: unknown, n: string): Buffer | undefined; zstr(b?: Buffer): string };
const MW = process.env.OMW_MWDATA;
/** What a page that has just been loaded knows of a death: the last number it was told, or none. */
const told = (c: TestClient, id: string): number => {
  const all = c.inbox.events.filter((e) => e.name === 'WorldKillCount').map((e) => e.value as { refId: string; count: number }).filter((v) => v.refId.toLowerCase() === id);
  return all.at(-1)?.count ?? 0;
};

const HULEEYA = 'huleeya', wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The made-up character signs in as somebody for whom Huleeya is dead, staff take that off, and they sign in again. */
async function mended(t: Parameters<typeof desk>[0]) {
  const d = await desk(t), first = await d.join('Avis');
  const charId = d.world.roster.inWorld().find((p) => p.accountKey === 'avis')!.charId;
  first.close();
  await wait(300);
  d.world.playerStore.update(charId, (doc) => { doc.kills = { [HULEEYA]: 1, mudcrab: 4 }; doc.journal = { ...doc.journal, a1_v_vivecinformants: 1, a1_7_huleeyainformant: 20 }; });
  const before = await d.join('Avis');
  await before.waitUntil(() => told(before, 'mudcrab') === 4, 'the counts of the record');
  const was = told(before, HULEEYA);
  const said = await d.cmd('deathcount', 'Avis', HULEEYA, '0', 'a', 'friend', 'did', 'it');
  await before.waitUntil(() => before.isClosed, 'they are sent out', 3000).catch(() => undefined);
  const after = await d.join('Avis');
  await after.waitUntil(() => told(after, 'mudcrab') === 4, 'the other counts are as they were');
  await wait(300);
  return { was, now: told(after, HULEEYA), said, out: before.isClosed, doc: d.world.playerStore.getCached(charId)!, audit: (await d.press('/world/audit?limit=50')).body.rows as Record<string, unknown>[], after };
}

test('OT3-3623: the count goes from 1 to 0 at the desk, they are sent out once, and the next page hears of no death', async (t) => {
  const r = await mended(t);
  assert.equal(r.said.body.ok, true, JSON.stringify(r.said.body));
  assert.match(String(r.said.body.message), /huleeya is counted dead 0 time\(s\) now \(was 1\)/);
  assert.deepEqual([r.was, r.now, r.out, r.after.isClosed], [1, 0, true, false]);
  assert.deepEqual(r.doc.kills, { mudcrab: 4 });
  assert.deepEqual([r.doc.journal?.a1_v_vivecinformants, r.doc.journal?.a1_7_huleeyainformant], [1, 20], 'the journal is as it was');
  assert.ok(r.audit.some((e) => JSON.stringify(e).includes('deathcount') && JSON.stringify(e).includes('"was":1')), 'the old count is in the audit');
});

test('OT3-3623: with what the page is told, Caius sends them away before it and no more after it', { skip: !MW || !existsSync(join(MW, 'Morrowind.esm')) }, async (t) => {
  // Every line of Caius that asks how often Huleeya is dead: its condition (kind 6, "dead") and what it does.
  const lines: { op: string; than: number; shuts: boolean }[] = [];
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    if (r.type !== 'INFO' || zstr(sub(r, 'ONAM')).toLowerCase() !== 'caius cosades') continue;
    r.subs.forEach(([k, v], i) => {
      const c = k === 'SCVR' ? /^.6DX(.)(.+)$/.exec(zstr(v)) : null;
      if (c?.[2]!.toLowerCase() === HULEEYA) lines.push({ op: c[1]!, than: r.subs[i + 1]![1].readInt32LE(0), shuts: /setdisposition 0[^]*goodbye/i.test(zstr(sub(r, 'BNAM'))) });
    });
  }
  assert.deepEqual(lines, [{ op: '3', than: 1, shuts: true }, { op: '3', than: 1, shuts: true }], 'the greeting and "Orders": dead once or more, and he shuts');
  const r = await mended(t);
  assert.deepEqual([r.was, r.now].map((n) => lines.filter((l) => n >= l.than).length), [2, 0]);
});
