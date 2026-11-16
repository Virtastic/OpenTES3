// OT3-278 (tables): one table set from one content list, stamped; the server refuses a set that
// does not fit the world. Synthetic TES3 files only (no game data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { checkStamp, describeProblem, readStamp, resolveTablesDir, TABLES_SCHEMA_MAX, TABLES_SCHEMA_MIN, type TablesStamp } from '../src/core/tables';
import { ContentTable } from '../src/core/content-table';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools');

type Sub = [string, Buffer];
const z = (b: Buffer | string) => Buffer.concat([typeof b === 'string' ? Buffer.from(b, 'latin1') : b, Buffer.from([0])]);
function record(type: string, subs: Sub[]): Buffer {
  const body = Buffer.concat(subs.map(([n, d]) => { const h = Buffer.alloc(8); h.write(n, 0, 'latin1'); h.writeUInt32LE(d.length, 4); return Buffer.concat([h, d]); }));
  const h = Buffer.alloc(16); h.write(type, 0, 'latin1'); h.writeUInt32LE(body.length, 4);
  return Buffer.concat([h, body]);
}
const header = () => record('TES3', [['HEDR', Buffer.alloc(300)]]);
const spel = (id: Buffer | string) => { const spdt = Buffer.alloc(12); return record('SPEL', [['NAME', z(id)], ['SPDT', spdt]]); };
const misc = (id: string) => record('MISC', [['NAME', z(id)]]);

const stamp = (names: string[], extra: Partial<TablesStamp> = {}): TablesStamp => ({
  schema: TABLES_SCHEMA_MAX, tool: 't', builtAt: '', encoding: 'win1252',
  content: names.map((name) => ({ name, size: 100, sha256: '' })), ...extra,
});
const VANILLA = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
const WORLD = ['builtin.omwscripts', ...VANILLA, 'mp.omwscripts'];

test('a stamp that fits the world has no problems (omwscripts and case ignored)', () => {
  assert.deepEqual(checkStamp(stamp(VANILLA), WORLD.map((n) => n.toLowerCase())), []);
});
test('schema too old / too new', () => {
  assert.equal(checkStamp(stamp(VANILLA, { schema: TABLES_SCHEMA_MIN - 1 }), WORLD)[0]?.kind, 'schema_old');
  assert.equal(checkStamp(stamp(VANILLA, { schema: TABLES_SCHEMA_MAX + 1 }), WORLD)[0]?.kind, 'schema_new');
  assert.match(describeProblem(checkStamp(stamp(VANILLA, { schema: 0 }), WORLD)[0]!), /regenerate ALL tables/);
});
test('a plugin on only one side', () => {
  const p = checkStamp(stamp(VANILLA), [...WORLD, 'QuestMod.esp']);
  assert.deepEqual(p, [{ kind: 'only_in_world', files: ['questmod.esp'] }]);
  const q = checkStamp(stamp([...VANILLA, 'Stray.esp']), WORLD);
  assert.deepEqual(q, [{ kind: 'only_in_tables', files: ['stray.esp'] }]);
});
test('same plugins, different order', () => {
  assert.equal(checkStamp(stamp(['Morrowind.esm', 'Bloodmoon.esm', 'Tribunal.esm']), WORLD)[0]?.kind, 'order');
});
test('different file size (another edition) when the size is known', () => {
  const p = checkStamp(stamp(VANILLA), WORLD, { sizes: new Map([['morrowind.esm', 99]]) });
  assert.deepEqual(p, [{ kind: 'size', file: 'Morrowind.esm', tables: 100, world: 99 }]);
  assert.deepEqual(checkStamp(stamp(VANILLA), WORLD, { sizes: new Map([['morrowind.esm', 100]]) }), []);
});

test('ContentTable: stamp read with the set, mismatch on adopt, sections and missing file reported', async () => {
  const shared = mkdtempSync(join(tmpdir(), 'tstamp-shared-'));
  const set = mkdtempSync(join(tmpdir(), 'tstamp-set-'));
  writeFileSync(join(set, 'tables-stamp.json'), JSON.stringify(stamp(VANILLA)));
  writeFileSync(join(set, 'content-table.json'), JSON.stringify({ items: ['a'], spells: { s: { mag: 1, dur: 1, t: 0 } }, races: { r: {} }, classes: { c: {} } }));
  writeFileSync(join(shared, 'content-table.json'), JSON.stringify({ items: ['stale'], stashes: ['x|c:1:1'] }));
  const t = await ContentTable.load(shared, set);
  assert.equal(t.stamp?.content.length, 3);
  assert.ok(t.isKnownItem('a') && !t.isKnownItem('stale'), 'the set\'s generated section wins over the operator copy');
  assert.ok(t.stashes.has('x|c:1:1'), 'operator-only sections are kept');
  assert.ok(!t.missingSections.includes('items') && t.missingSections.includes('effects'));
  t.adoptContentList(WORLD);
  assert.deepEqual(t.stampProblems, []);
  t.adoptContentList([...WORLD, 'QuestMod.esp']);
  assert.equal((t.stampProblems as { kind: string }[])[0]?.kind, 'only_in_world');
  const none = await ContentTable.load(mkdtempSync(join(tmpdir(), 'tstamp-none-')), mkdtempSync(join(tmpdir(), 'tstamp-none2-')));
  assert.equal(none.stamp, undefined);
  assert.ok(none.missingSections.includes('items'));
});

test('resolveTablesDir: env, then a regenerated set, then the image', () => {
  const shared = mkdtempSync(join(tmpdir(), 'tstamp-res-'));
  assert.equal(resolveTablesDir(shared, {}, '/app'), '/app/phase-tables');
  mkdirSync(join(shared, 'tables', 'current'), { recursive: true });
  writeFileSync(join(shared, 'tables', 'current', 'tables-stamp.json'), '{}');
  assert.equal(resolveTablesDir(shared, {}, '/app'), join(shared, 'tables', 'current'));
  assert.equal(resolveTablesDir(shared, { OMW_PHASE_TABLES: '/x' }, '/app'), '/x');
});

function dataDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'tstamp-data-'));
  // 0x92 is a right single quote in cp1252 (U+2019); latin1 read it as U+0092.
  writeFileSync(join(d, 'Morrowind.esm'), Buffer.concat([header(), spel(Buffer.from([0x61, 0x92, 0x62])), misc('vanilla_item')]));
  writeFileSync(join(d, 'Stray.esp'), Buffer.concat([header(), misc('stray_item')]));
  mkdirSync(join(d, 'mods', 'm'), { recursive: true });
  writeFileSync(join(d, 'mods', 'm', 'Mod.esp'), Buffer.concat([header(), misc('mod_item')]));
  return d;
}
const build = (data: string, out: string, ...args: string[]) => {
  const r = spawnSync('sh', [join(TOOLS, 'build-tables.sh'), data, out, ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
};

test('build-tables.sh: default list = the masters only (a stray plugin is ignored), stamped, cp1252', () => {
  const d = dataDir();
  const out = join(mkdtempSync(join(tmpdir(), 'tstamp-out-')), 'set');
  build(d, out, '--build-id', 'abc');
  const ct = JSON.parse(readFileSync(join(out, 'content-table.json'), 'utf8')) as { items: string[]; spells: Record<string, unknown> };
  assert.deepEqual(ct.items, ['vanilla_item']);
  assert.ok('a’b' in ct.spells, 'decoded as cp1252');
  const { stamp: s } = readStamp(out);
  assert.equal(s?.tool, 'abc');
  assert.deepEqual(s?.content.map((c) => c.name), ['Morrowind.esm']);
  assert.equal(s?.content[0]?.size, readFileSync(join(d, 'Morrowind.esm')).length);
  assert.ok(s?.tables?.['content-table.json'] && s.tables['phase-refs.json']);
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'cell-water.json'), 'utf8')), { water: {}, arrivals: {} }, 'OT3-534: written, empty for dry content');
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'phase-load-order.json'), 'utf8')), ['Morrowind.esm']);
});

test('build-tables.sh --content-list: the world\'s order, mod folders included; --encoding win1251', () => {
  const d = dataDir();
  const list = join(d, 'list.txt');
  writeFileSync(list, '# world\nMorrowind.esm\nbuiltin.omwscripts\nmods/m/Mod.esp\n');
  const out = join(mkdtempSync(join(tmpdir(), 'tstamp-out-')), 'set');
  build(d, out, '--content-list', list, '--encoding', 'win1251');
  const ct = JSON.parse(readFileSync(join(out, 'content-table.json'), 'utf8')) as { items: string[]; spells: Record<string, unknown> };
  assert.deepEqual(ct.items, ['mod_item', 'vanilla_item']);
  const { stamp: s } = readStamp(out);
  assert.deepEqual(s?.content.map((c) => c.name), ['Morrowind.esm', 'Mod.esp']);
  assert.equal(s?.encoding, 'win1251');
  assert.ok(existsSync(join(out, 'content-list.txt')));
});

test('[phases] requireMatchingTables: on by default, off under harness auth, explicit wins', async () => {
  const { loadConfig } = await import('../src/config');
  const dir = (toml: string) => { const d = mkdtempSync(join(tmpdir(), 'tstamp-cfg-')); writeFileSync(join(d, 'config.toml'), toml); return d; };
  assert.equal(loadConfig(dir('')).phases.requireMatchingTables, true);
  assert.equal(loadConfig(dir('[login]\nallowHarnessAuth = true\n')).phases.requireMatchingTables, false);
  assert.equal(loadConfig(dir('[login]\nallowHarnessAuth = true\n[phases]\nrequireMatchingTables = true\n')).phases.requireMatchingTables, true);
});

test('tableContentList: the masters, then the mods\' plugins from their data= dirs (last dir wins), no omwscripts', async () => {
  const { tableContentList } = await import('../src/core/tables');
  const d = dataDir();
  const list = tableContentList({ ok: true, dir: d, contentFiles: ['Morrowind.esm'], archives: [], missing: [], reason: '' },
    { dataDirs: ['mods/m'], content: ['Mod.esp', 'x.omwscripts'] });
  assert.deepEqual(list.map((e) => [e.name, e.path]), [['Morrowind.esm', join(d, 'Morrowind.esm')], ['Mod.esp', join(d, 'mods', 'm', 'Mod.esp')]]);
});

test('regenerateTables: builds into a new dir and swaps tables/current; a failed build leaves it alone', async () => {
  const { regenerateTables } = await import('../src/core/tablebuild');
  const d = dataDir();
  const shared = mkdtempSync(join(tmpdir(), 'tstamp-regen-'));
  const list = [{ name: 'Morrowind.esm', path: join(d, 'Morrowind.esm') }, { name: 'Mod.esp', path: join(d, 'mods', 'm', 'Mod.esp') }];
  const r = await regenerateTables({ sharedDir: shared, dataDir: d, list, toolsDir: TOOLS, now: new Date(1) });
  assert.ok(r.ok, r.output);
  assert.equal(resolveTablesDir(shared, {}, '/app'), join(shared, 'tables', 'current'));
  assert.deepEqual(readStamp(join(shared, 'tables', 'current')).stamp?.content.map((c) => c.name), ['Morrowind.esm', 'Mod.esp']);
  const bad = await regenerateTables({ sharedDir: shared, dataDir: d, list: [{ name: 'Gone.esp', path: join(d, 'Gone.esp') }], toolsDir: TOOLS, now: new Date(2) });
  assert.equal(bad.ok, false);
  assert.deepEqual(readStamp(join(shared, 'tables', 'current')).stamp?.content.map((c) => c.name), ['Morrowind.esm', 'Mod.esp']);
});

test('esm-reader decodes with the engine\'s code page (win1252 default, win1250/win1251 selectable)', async () => {
  const r = await import('../tools/esm-reader.mjs' as string) as { zstr(b: Buffer): string; setEncoding(e: string): void; currentEncoding(): string };
  const b = Buffer.from([0xc0, 0xe9, 0x92, 0]);
  try {
    assert.equal(r.zstr(b), 'Àé’');
    r.setEncoding('win1251');
    assert.equal(r.zstr(b), 'Ай’');
    r.setEncoding('win1250');
    assert.equal(r.zstr(b), 'Ŕé’');
    assert.throws(() => r.setEncoding('latin1'));
  } finally { r.setEncoding('win1252'); }
});

test('script-classes.json carries a textHash per script; an override for another text is warned', () => {
  const d = mkdtempSync(join(tmpdir(), 'tstamp-scpt-'));
  const schd = Buffer.alloc(52); schd.write('myscript', 0, 'latin1');
  const scpt = record('SCPT', [['SCHD', schd], ['SCTX', Buffer.from('begin myscript\nend', 'latin1')]]);
  writeFileSync(join(d, 'Morrowind.esm'), Buffer.concat([header(), scpt]));
  const ov = join(d, 'ov.json');
  writeFileSync(ov, JSON.stringify({ overrides: { myscript: { run: 'world', reason: 't', textHash: '0000000000000000' } } }));
  const out = join(d, 'out');
  const r = spawnSync(process.execPath, [join(TOOLS, 'scan-quests.mjs'), '--out-dir', out, '--overrides', ov, '--data-dir', d], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const sc = JSON.parse(readFileSync(join(out, 'script-classes.json'), 'utf8')) as Record<string, { textHash?: string; why: string[] }>;
  assert.match(sc.myscript?.textHash ?? '', /^[0-9a-f]{16}$/);
  assert.ok(sc.myscript?.why.includes('override-text-changed'));
  assert.match(r.stderr, /WARNING script myscript: its text differs/);
  const rep = JSON.parse(readFileSync(join(out, 'phase-scan-report.json'), 'utf8')) as { scriptRun: { overrideTextChanged?: string[] } };
  assert.deepEqual(rep.scriptRun.overrideTextChanged, ['myscript']);
});

// integration (OT3-278): one generator for every branch's sections. Against a REAL table set
// (OMW_TEST_TABLES=<dir built by tools/build-tables.sh from retail data>); skipped when absent,
// so the image build and a checkout without game data pass.
import { CONTENT_TABLE_SECTIONS } from '../src/core/content-table';
import { TABLES_SCHEMA_GENERATOR } from '../src/core/tables';
import { startServer } from '../src/server';
import { tmpDataDir } from './helpers';

test('operator questItems add to the generated list; carriers/containers come from the set', async () => {
  const shared = mkdtempSync(join(tmpdir(), 'tstamp-q-shared-'));
  const set = mkdtempSync(join(tmpdir(), 'tstamp-q-set-'));
  writeFileSync(join(set, 'tables-stamp.json'), JSON.stringify(stamp(VANILLA)));
  writeFileSync(join(set, 'content-table.json'), JSON.stringify({ items: ['a'], questItems: ['gen_item'], questCarriers: { npc: ['gen_item'] } }));
  writeFileSync(join(shared, 'content-table.json'), JSON.stringify({ questItems: ['Hand_Item'], questCarriers: { npc: ['stale'] } }));
  const t = await ContentTable.load(shared, set);
  assert.ok(t.isQuestItem('gen_item') && t.isQuestItem('hand_item'), 'neither list shadows the other');
  assert.deepEqual(t.questItemsCarriedBy('npc'), ['gen_item']);
});

test('the schema was bumped once for the combined shape and the server reads exactly it', () => {
  assert.equal(TABLES_SCHEMA_GENERATOR, 3);
  assert.ok(TABLES_SCHEMA_MIN <= TABLES_SCHEMA_GENERATOR && TABLES_SCHEMA_GENERATOR <= TABLES_SCHEMA_MAX);
});

const REAL = process.env.OMW_TEST_TABLES;
test('a real merged table set: every expected section, the current schema, a clean boot', { skip: !REAL || !existsSync(join(REAL, 'content-table.json')) }, async (t) => {
  const table = await ContentTable.load(mkdtempSync(join(tmpdir(), 'tstamp-real-')), REAL!);
  assert.deepEqual(table.missingSections, [], 'every CONTENT_TABLE_SECTIONS key is present and non-empty');
  assert.equal(CONTENT_TABLE_SECTIONS.length >= 9, true);
  assert.equal(table.stamp?.schema, TABLES_SCHEMA_GENERATOR);
  assert.ok(table.isQuestItem('bk_a1_1_caiuspackage') || table.questItems.size > 100, 'containers\' depletion rule reads the generated questItems');
  const fg = table.factionRanks('fighters guild');
  assert.ok(typeof fg === 'number' && fg >= 10, 'progression: faction ranks');
  // A server booted on the set logs neither sections_missing nor stamp_mismatch.
  const lines: string[] = [];
  const orig = process.stdout.write.bind(process.stdout);
  (process.stdout as { write: unknown }).write = (chunk: unknown, ...rest: unknown[]) => { lines.push(String(chunk)); return (orig as (...a: unknown[]) => boolean)(chunk, ...rest); };
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = REAL!;
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  } finally {
    (process.stdout as { write: unknown }).write = orig;
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
  t.after(() => server?.close());
  const out = lines.join('');
  assert.match(out, /content_table\.stamp"/);
  for (const bad of ['content_table.sections_missing', 'content_table.stamp_mismatch', 'content_table.missing"', 'content_table.unstamped', 'content_table.bad_'])
    assert.equal(out.includes(bad), false, bad);
});
