// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3653 (finding 2559): the way back from January to the Christmas release. A friend's own pack for a companion, kept behind the
// body they saw fall (`was`), is thrown away by 40fbfa0f6; tools/before-rollback.mjs puts it where that build keeps such a pack.
// The first test runs 40fbfa0f6's own server on what this one wrote, with the tool and without. SYNTHETIC DATA ONLY.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmpDir } from './tmpdirs';
import { oldTree } from './upgradefixture';
import { PlayerStore, type PlayerDoc } from '../src/persist/playerstore';
// @ts-ignore -- a plain .mjs tool, no types
import { unpack as unpackJs } from '../tools/before-rollback.mjs';

const OLD = '40fbfa0f6', HERE = import.meta.dirname, SERVER = join(HERE, '..'), CELL = '0,0', X = 'c:60:1';
const NO_HISTORY = spawnSync('git', ['cat-file', '-e', `${OLD}^{commit}`], { cwd: HERE }).status === 0 ? false
  : `needs the git history: ${OLD}, the build that is live, is not in this copy (the image build has none). Run it in a checkout before a release`;
type Item = { id: string; n: number; st?: { n?: number; soul?: string }[] };
type Out = Record<string, unknown>;
type Who = { doc: PlayerDoc; facts: Record<string, Record<string, { t: string; fell?: boolean }>> };
const unpack = unpackJs as (charId: string, who: Who, other: (c: string) => Who | undefined) => Record<string, number> | undefined;

function drive<T>(tree: string, cmd: 'play' | 'back', spec: Out): T {
  const work = tmpDir('omw-packback-'), specPath = join(work, 'spec.json'), outPath = join(work, 'out.json');
  writeFileSync(specPath, JSON.stringify(spec));
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'test/fixtures/packback.mjs', cmd, specPath, outPath],
    { cwd: tree, encoding: 'utf8', timeout: 180_000, env: { ...process.env, OMW_LOG_LEVEL: 'warn' } });
  const out = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) as { ok: boolean; error?: string } : undefined;
  assert.ok(out?.ok, `${cmd}: ${out?.error ?? `no answer (${r.status})`}\n${r.stderr.slice(-2000)}\n${r.stdout.slice(-2000)}`);
  return out as unknown as T;
}
const tool = (...args: string[]): { status: number | null; sum: Record<string, number | string | boolean>; stderr: string } => {
  const r = spawnSync(process.execPath, ['--no-warnings', join(SERVER, 'tools', 'before-rollback.mjs'), ...args], { encoding: 'utf8' });
  return { status: r.status, sum: r.stdout ? JSON.parse(r.stdout) as Record<string, number> : {}, stderr: r.stderr };
};
const docs = (dir: string, file = 'players.db'): Map<string, PlayerDoc> => {
  const db = new DatabaseSync(join(dir, file), { readOnly: true });
  try { return new Map((db.prepare('SELECT key, doc FROM players').all() as { key: string; doc: string }[]).map((r) => [r.key, JSON.parse(r.doc) as PlayerDoc])); } finally { db.close(); }
};
const counts = (items: readonly Item[] | undefined): Record<string, number> => Object.fromEntries((items ?? []).map((i) => [i.id, i.n]));
/** Fields 40fbfa0f6 does not know: the tool and that build must leave them in the record. */
const NEWER = { fell: { 'falura llervu': 'own', 'nartise arobar': 'other' }, corprusSeenH: 40, exited: true } satisfies Partial<PlayerDoc>;
/** In a process of its own: a PlayerStore keeps its file open until the process ends, and the tool refuses a file somebody has open. */
const layDown = (dir: string, charId: string, more: Partial<PlayerDoc>): void => {
  const code = `const { PlayerStore } = await import('./src/persist/playerstore.ts'); const [dir, id, more] = process.argv.slice(1);
    const store = new PlayerStore(dir); store.update(id, (d) => { Object.assign(d, JSON.parse(more)); }); await store.close(); process.exit(0);`;
  const r = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code, dir, charId, JSON.stringify(more)], { cwd: SERVER, encoding: 'utf8', timeout: 60_000, env: { ...process.env, OMW_LOG_LEVEL: 'warn' } });
  assert.equal(r.status, 0, r.stderr);
};
const newer = (d: PlayerDoc): Partial<PlayerDoc> => ({ fell: d.fell, corprusSeenH: d.corprusSeenH, exited: d.exited });
/** How many of `id` there are with everybody, in packs and in companions' packs. */
const everywhere = (all: Map<string, PlayerDoc>, id: string): number => [...all.values()]
  .flatMap((d) => [d.inventory ?? [], ...Object.values(d.followerPacks ?? {}).flatMap((p) => [p.items, p.was?.items ?? []])]).flat().reduce((n, i) => n + (i.id === id ? i.n : 0), 0);

test(`OT3-3653: this build keeps a friend's own pack behind the body, the tool runs, ${OLD} starts: they have every item, once; without the tool all of it is gone`, { skip: NO_HISTORY, timeout: 600_000 }, async () => {
  const KATANA = 'daedric katana', GEM = 'misc_soulgem_common', LENT = 'bk_ashland_hymns';
  const gives = [{ id: KATANA, n: 1 }, { id: 'potion_heal', n: 3 }, { id: GEM, n: 1 }];
  const dir = join(tmpDir('omw-packback-data-'), 'data');
  const spec = { dataDir: dir, gives, states: { [GEM]: [{ n: 1, soul: 'scamp' }] }, lends: LENT };
  const made = drive<{ a: string; b: string }>(SERVER, 'play', spec);
  layDown(dir, made.b, NEWER);
  const before = docs(dir), row = before.get(made.b)!.followerPacks![X]!;
  // What the whole test stands on: otherwise it proves nothing.
  assert.deepEqual(newer(before.get(made.b)!), NEWER, 'the newer fields are in the record the tool reads');
  assert.equal(row.dead, CELL, 'the body');
  assert.deepEqual(counts(row.was?.items), { iron_cuirass: 1, ...counts(gives) }, 'and their own pack behind it');
  assert.deepEqual([counts(row.items)[LENT], counts(before.get(made.a)!.followerPacks![X]!.items)[LENT]], [1, 1], 'what they lent lies on both bodies');

  const said = tool('--data', dir);
  assert.equal(said.status, 0, said.stderr);
  assert.deepEqual([said.sum['apply'], said.sum['characters'], said.sum['packs'], said.sum['things'], said.sum['odd']], [false, 1, 1, 6, 0]);
  assert.equal([made.a, made.b, 'Brannoc', KATANA].some((s) => (JSON.stringify(said.sum) + said.stderr).includes(s)), false, 'counts only');
  assert.deepEqual([...docs(dir)], [...before], 'the report writes nothing');
  const without = join(tmpDir('omw-packback-without-'), 'data');
  cpSync(dir, without, { recursive: true });

  const backups = tmpDir('omw-packback-backups-');
  assert.equal(tool('--data', dir, '--apply').status, 2, 'no backup dir: nothing is done');
  assert.deepEqual([...docs(dir)], [...before]);
  const did = tool('--data', dir, '--apply', '--backup-dir', backups);
  assert.equal(did.status, 0, did.stderr);
  const kept = readdirSync(backups);
  assert.equal(kept.length, 1);
  assert.deepEqual([...docs(backups, kept[0])], [...before], 'the backup is what was there before');
  const after = docs(dir), { followerPacks: now, ...rest } = after.get(made.b)!, { followerPacks: _had, ...were } = before.get(made.b)!;
  assert.deepEqual(rest, were, 'nothing else of theirs is touched');
  assert.deepEqual(Object.keys(now!), [X]);
  assert.deepEqual([now![X]!.dead, now![X]!.was, counts(now![X]!.items)], [undefined, undefined, { iron_cuirass: 1, ...counts(gives) }]);
  for (const [key, d] of before) if (key !== made.b) assert.deepEqual(after.get(key), d, 'and nobody else');
  const again = tool('--data', dir, '--apply', '--backup-dir', backups);
  assert.deepEqual([again.status, again.sum['packs'], readdirSync(backups).length], [0, 0, 1], 'a second run has nothing to do');
  assert.deepEqual([...docs(dir)], [...after]);

  const tree = oldTree(OLD);
  for (const f of ['partygroup.ts', join('fixtures', 'packback.mjs')]) cpSync(join(HERE, f), join(tree, 'test', f));
  type Back = { before?: string; seen: Record<string, number>; took: Record<string, boolean>; left: Record<string, number>; inventory: Item[]; itemStates: Record<string, { soul?: string }[]> };
  const lost = drive<Back>(tree, 'back', { ...spec, dataDir: without });
  assert.deepEqual([lost.before, lost.seen], ['dead', { iron_cuirass: 1 }], 'without the tool he comes as if nobody had ever given him anything');
  for (const { id } of gives) assert.equal(everywhere(docs(without), id), 0, `${id} is nowhere any more: this is what the tool is for`);

  const got = drive<Back>(tree, 'back', spec);
  assert.equal(got.before, 'dead', 'they came back beside the body');
  assert.deepEqual(got.seen, { iron_cuirass: 1, ...counts(gives) });
  assert.deepEqual(got.took, { [KATANA]: true, potion_heal: true, [GEM]: true });
  assert.deepEqual(got.left, { iron_cuirass: 1 });
  assert.deepEqual(counts(got.inventory), counts(gives), 'every item in their own hands');
  assert.deepEqual(got.itemStates[GEM]?.map((s) => s.soul), ['scamp'], 'the soul is still in the gem');
  const end = docs(dir);
  assert.deepEqual(end.get(made.b)!.fell, NEWER.fell, `${OLD} has written the record too: whose hand it was is still in it (finding 2696)`);
  for (const { id, n } of gives) assert.equal(everywhere(end, id), n, `${id}: no more than there were`);
  assert.deepEqual([everywhere(end, LENT), counts(end.get(made.a)!.followerPacks![X]!.items)[LENT]], [1, 1], 'what they lent lies on the friend\'s body, once');
});

// The rule by itself: needs no history.
type Pack = NonNullable<PlayerDoc['followerPacks']>[string];
const pack = (more: Partial<Pack>, ...items: Item[]): Pack => ({ home: CELL, stateSeq: 1, items, origin: [], ...more });
const who = (t: string | undefined, row: Pack, fell = false): Who =>
  ({ doc: { followerPacks: { [X]: row } } as unknown as PlayerDoc, facts: { [CELL]: t === undefined ? {} : { [X]: { t, ...(fell ? { fell } : {}) } } } });
const now = (w: Who): Pack => w.doc.followerPacks![X]!;
const GEAR = { id: 'iron_cuirass', n: 1 }, OWN = { id: 'rh_keepsake', n: 2 }, LENT = { id: 'rh_book', n: 1 };

test('OT3-3653: what they had put on the body themselves goes into their pack, with its soul; the dead one\'s gear does not', () => {
  const gem = { id: 'rh_gem', n: 2, st: [{ n: 1, soul: 'scamp' }] };
  const w = who('dead', pack({ dead: CELL, stateSeq: 7, origin: [GEAR], was: pack({}, OWN) }, GEAR, gem));
  assert.deepEqual(unpack('b', w, () => undefined), { packs: 1, things: 2, fromBody: 2, leftBehind: 1, odd: 0 });
  assert.deepEqual(now(w), { home: CELL, stateSeq: 8, origin: [], items: [OWN, gem] });
});
test('OT3-3653: what they had lent stays on the friend\'s body if it is there still, and is theirs again if it is on nobody else\'s', () => {
  const mine = (): Who => who('dead', pack({ dead: CELL, id: 'k1', laid: { b: { rh_book: 1 } }, laidWith: 'a', origin: [GEAR, LENT], stolen: [{ from: 'b', marks: [{ item: 'rh_book', owner: 'x', count: 1 }] }], was: pack({}, OWN) }, GEAR, LENT));
  const theirs = (t: string | undefined, id: string): Who => who(t, pack({ dead: CELL, id, laid: { b: { rh_book: 1 } } }, GEAR, LENT));
  const there = mine();
  unpack('b', there, (c) => (c === 'a' ? theirs('dead', 'k1') : undefined));
  assert.deepEqual([counts(now(there).items), now(there).stolen], [{ rh_keepsake: 2 }, undefined]);
  for (const [why, other] of [['nobody', undefined], ['another companion of the friend\'s', theirs('dead', 'k2')], ['he has risen for the friend', theirs(undefined, 'k1')]] as const) {
    const w = mine();
    unpack('b', w, () => other);
    assert.deepEqual([counts(now(w).items), now(w).stolen?.length], [{ rh_keepsake: 2, rh_book: 1 }, 1], why);
  }
});
test('OT3-3653: he had stood up for them once before, so the body says nothing about whose things are on it: what they had lent is there once all the same', () => {
  for (const [there, book] of [[true, 1], [false, 2]] as const) { // one lent, one put on the body by hand
    const w = who('dead', pack({ dead: CELL, id: 'k1', laid: { b: { rh_book: 1 } }, laidWith: 'a', was: pack({}, OWN) }, { id: 'rh_book', n: 2 }));
    unpack('b', w, () => (there ? who('dead', pack({ dead: CELL, id: 'k1', laid: { b: { rh_book: 1 } } }, GEAR, LENT)) : undefined));
    assert.deepEqual(counts(now(w).items), { rh_keepsake: 2, rh_book: book }, there ? 'on the friend\'s body as well' : 'on nobody else\'s');
  }
});
test('OT3-3653: he has risen for them already: their own pack only; fallen in a fight others go on with is dead', () => {
  const row = (): Pack => pack({ dead: CELL, was: pack({}, OWN) }, LENT);
  for (const [t, fell, want] of [[undefined, false, { rh_keepsake: 2 }], ['forked', true, { rh_keepsake: 2, rh_book: 1 }]] as const) {
    const w = who(t, row(), fell);
    unpack('b', w, () => undefined);
    assert.deepEqual(counts(now(w).items), want);
  }
});
test('OT3-3653: a pack without one behind it, a body without one, and a form this build does not write are left alone', () => {
  for (const [row, odd] of [[pack({}, OWN), 0], [pack({ dead: CELL }, GEAR), 0], [pack({ was: pack({}, OWN) }, GEAR), 1], [pack({ dead: CELL, was: pack({ dead: CELL }, OWN) }, GEAR), 1]] as const) {
    const w = who('dead', row), had = structuredClone(w.doc);
    assert.equal(unpack('b', w, () => undefined)?.['odd'] ?? 0, odd);
    assert.deepEqual(w.doc, had);
  }
});
test('OT3-3734: a record with fields the older build does not know: the tool changes the companion\'s pack and nothing else', async () => {
  const dir = tmpDir('omw-packback-newer-');
  layDown(dir, 'b', { ...NEWER, inventory: [{ id: 'iron dagger', n: 1 }], followerPacks: { [X]: pack({ dead: CELL, was: pack({}, OWN) }, GEAR) } });
  const had = docs(dir).get('b')!;
  assert.deepEqual(newer(had), NEWER);
  const did = tool('--data', dir, '--apply', '--backup-dir', tmpDir('omw-packback-newer-kept-'));
  assert.deepEqual([did.status, did.sum['packs']], [0, 1], did.stderr);
  const { followerPacks: now2, ...rest } = docs(dir).get('b')!, { followerPacks: _was, ...were } = had;
  assert.deepEqual(rest, were);
  assert.deepEqual([now2![X]!.was, now2![X]!.dead], [undefined, undefined], 'the pack is put away');
});
test('OT3-3653: refused while a server has the database open; the report is not', async (t) => {
  const dir = tmpDir('omw-packback-open-'), store = new PlayerStore(dir);
  t.after(() => store.close());
  store.update('b', (d) => { Object.assign(d, { followerPacks: { [X]: pack({ dead: CELL, was: pack({}, OWN) }) } }); });
  await store.flushAll();
  const said = tool('--data', dir), did = tool('--data', dir, '--apply', '--backup-dir', dir);
  assert.deepEqual([said.status, said.sum['packs']], [0, 1], said.stderr);
  assert.equal(did.status, 1);
  assert.match(did.stderr, /REFUSED: .*stop the server first/);
  assert.equal(readdirSync(dir).some((f) => f.includes('before-rollback')), false);
});
