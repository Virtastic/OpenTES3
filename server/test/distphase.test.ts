// OT3-2064: from afar a player saw every stage of a stronghold and of Raven Rock at once: the distant chunks draw
// a cell's objects from the content files, and the scripts that hide the stages which are not the player's own only
// run once the cell is loaded. mwscript/selfstate.cpp asks those scripts beforehand, without running them on the
// world. This test compiles it with the game's own script compiler and interpreter; the last part, over the retail
// scripts, needs OMW_MWDATA (or play/mwdata) and skips without it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const OMW = join(ROOT, 'openmw');
const DATA = process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata');
const hasGxx = spawnSync('g++', ['--version']).status === 0;
const opts = { skip: !existsSync(join(OMW, 'components', 'interpreter')) ? 'no engine sources here' : !hasGxx ? 'no g++' : false };
const retail = { skip: opts.skip || (existsSync(join(DATA, 'Morrowind.esm')) ? false : 'no retail data') };

let dir = '';
type Verdicts = Map<string, { state: string; why: string }>;

before(async () => {
  if (opts.skip) return;
  dir = mkdtempSync(join(tmpdir(), 'distphase-'));
  const compiler = ['controlparser', 'declarationparser', 'discardparser', 'errorhandler', 'exprparser', 'extensions', 'extensions0',
    'fileparser', 'generator', 'junkparser', 'lineparser', 'literals', 'locals', 'output', 'parser', 'scanner', 'scriptparser',
    'skipparser', 'stringparser'].map((f) => `components/compiler/${f}.cpp`);
  const files = [...compiler, ...['defines', 'installopcodes', 'interpreter', 'runtime'].map((f) => `components/interpreter/${f}.cpp`),
    ...['refid', 'formid', 'stringrefid', 'generatedrefid', 'indexrefid', 'esm3exteriorcellrefid'].map((f) => `components/esm/${f}.cpp`),
    'components/misc/messageformatparser.cpp', 'apps/openmw/mwscript/selfstate.cpp', '../server/test/selfstate-host.cpp'];
  const run = promisify(execFile);
  const objects = files.map((f) => join(dir, basename(f, '.cpp') + '.o'));
  let next = 0; // eight at a time
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < files.length) {
      const i = next++;
      await run('g++', ['-std=c++20', '-O0', '-w', '-I.', '-c', files[i]!, '-o', objects[i]!], { cwd: OMW });
    }
  }));
  execFileSync('g++', [...objects, '-o', join(dir, 'host')]);
}, { timeout: 900_000 });
after(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

function judge(blocks: string, cases: string[]): Verdicts[] {
  const file = join(dir, `scripts-${Math.random().toString(36).slice(2)}`);
  writeFileSync(file, Buffer.from(blocks, 'latin1'));
  const r = spawnSync(join(dir, 'host'), [file], { input: cases.join('\n') + '\n', maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr.toString().slice(0, 400));
  return r.stdout.toString().split('==\n').slice(0, cases.length).map((part) => new Map(part.trim().split('\n').filter(Boolean)
    .map((l) => { const [name, state, why] = l.split('\t'); return [name!, { state: state!, why: why ?? '' }]; })));
}
const script = (name: string, body: string) => { const t = `Begin ${name}\n${body}\nEnd\n`; return `S ${name} ${Buffer.byteLength(t, 'latin1')}\n${t}`; };

test('OT3-2064: an object is asked for its own state without being run on the world', opts, () => {
  const blocks = 'G stage s\nG other f\nI someone\nI player\n'
    + script('later', 'if ( stage > 2 )\n if ( GetDisabled == 1 )\n  enable\n endif\nelse\n if ( GetDisabled == 0 )\n  disable\n endif\nendif')
    + script('cleared', 'if ( GetDisabled == 0 )\n if ( stage >= 1 )\n  Disable\n endif\nendif')
    + script('quest', 'if ( GetJournalIndex "q one" < 10 )\n Disable\n "someone"->Enable\nelse\n Enable\nendif')
    + script('counter', 'short n\nwhile ( n < 5 )\n set n to n + 1\nendwhile\nif ( n == 5 )\n if ( stage == 0 )\n  disable\n endif\nendif')
    + script('forever', 'while ( stage == 0 )\n set other to other + 1\nendwhile\ndisable')
    + script('writes', 'set stage to 7\nif ( stage == 7 )\n disable\nelse\n enable\nendif')
    + script('near', 'if ( GetDistance player < 500 )\n disable\nendif')
    + script('plain', 'if ( OnActivate == 1 )\n Activate\nendif');
  const [fresh, three, done, seven] = judge(blocks, ['', 'stage=3', 'stage=1;j:q one=10', 'stage=7']) as [Verdicts, Verdicts, Verdicts, Verdicts];
  const states = (v: Verdicts) => Object.fromEntries([...v].map(([k, x]) => [k, x.state]));
  assert.deepEqual(states(fresh), { cleared: 'unsettled', counter: 'hidden', forever: 'unsettled', later: 'hidden', near: 'unsettled',
    quest: 'hidden', writes: 'hidden' }, 'and a script that never says disable is not asked');
  assert.equal(fresh.get('forever')!.why, 'too long', 'a loop that does not end is given up');
  assert.match(fresh.get('near')!.why, /unknown opcode/, 'what depends on where the player stands is not judged');
  assert.equal(three.get('later')!.state, 'shown', 'its stage came: seen from afar without a visit');
  assert.equal(three.get('cleared')!.state, 'hidden', 'the trees the builders cut are gone');
  assert.equal(done.get('quest')!.state, 'shown', 'the journal is the player\'s own');
  assert.equal(seven.get('counter')!.state, 'unsettled');
});

test('OT3-2064: a cell the player has been in keeps what they saw, until the answer changes', opts, () => {
  const play = (lines: string[]) => spawnSync(join(dir, 'host'), [], { input: lines.join('\n') + '\n' }).stdout.toString().trim().split('\n');
  assert.deepEqual(play(['ask tower 1 1 0', 'set tower=1 trees=0', 'set tower=1 trees=0', 'ask tower 1 1 0', 'ask rock 1 1 0', 'ask rock 1 1 1']),
    ['shown', 'changed 2', 'changed 0', 'hidden', 'shown', 'hidden'], 'never visited: the script decides; one that says nothing leaves what is known');
  assert.deepEqual(play(['set tower=1', 'left 1 1', 'ask tower 1 1 0', 'ask tower 2 1 0', 'ask tower 1 1 1']),
    ['changed 1', 'shown', 'hidden', 'hidden'], "a friend's tower, seen from inside, does not vanish on the way out; one in the next cell is not known");
  assert.deepEqual(play(['set tower=1', 'left 1 1', 'set tower=0', 'ask tower 1 1 1', 'left 1 1', 'ask tower 1 1 1']),
    ['changed 1', 'changed 1', 'shown', 'hidden'], 'the stage came while away: it stands without a visit');
  assert.deepEqual(play(['set tower=1', 'left 1 1', 'forget', 'ask tower 1 1 0', 'set', 'ask tower 1 1 0']),
    ['changed 1', 'hidden', 'changed 1', 'shown'], 'another game loaded: nobody has been anywhere');
});

test('OT3-2064: the distant chunks ask, the loaded cells do not', opts, () => {
  const src = (p: string) => readFileSync(join(OMW, 'apps', 'openmw', p), 'utf8');
  const paging = src('mwrender/objectpaging.cpp'), scene = src('mwworld/scene.cpp');
  assert.match(paging, /const ESM::RefId script = activeGrid \? ESM::RefId\(\) : getScript\(type, ref\.mRefId, store\);/);
  assert.match(paging, /if \(mRefTrackerLocked\)[^\n]*\n\s*return false;\n\s*for \(const LeftObject/, 'cells unloaded for another game are not remembered');
  assert.match(paging, /mForgotCells \|= mStates\.forgetCells\(\);/);
  assert.match(paging, /if \(mRefTracker == mRefTrackerNew && !std::exchange\(mForgotCells, false\)\)/, 'nor are the chunks built from them kept');
  const change = scene.slice(scene.indexOf('void Scene::changeCellGrid('));
  assert.ok(change.indexOf('updateSelfStates();') > 0 && change.indexOf('updateSelfStates();') < change.indexOf('preloadTerrain('), 'asked before the first distant chunk is built');
  assert.match(scene, /mRendering\.pagingCellLeft\(\*cell\)/);
  assert.match(src('mwrender/renderingmanager.cpp'), /return mObjectPaging != nullptr && Settings::terrain\(\)\.mObjectPagingScriptState;/, 'nothing on the sim peer');
});

test('OT3-2064: the retail stages stand one at a time', retail, async () => {
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as unknown as {
    readRecords: (p: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; sub: (r: unknown, n: string) => Buffer | undefined; zstr: (b?: Buffer) => string };
  const blocks: string[] = [], texts = new Map<string, string>(), byScript = new Map<string, Set<string>>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) {
    for (const rec of readRecords(join(DATA, f))) {
      if (rec.type === 'SCPT') { texts.set(sub(rec, 'SCHD')!.toString('latin1', 0, 32).replace(/\0.*$/s, '').toLowerCase(), sub(rec, 'SCTX')!.toString('latin1').replace(/\0.*$/s, '')); continue; }
      const id = zstr(sub(rec, 'NAME'));
      if (rec.type === 'GLOB') blocks.push(`G ${id} ${sub(rec, 'FNAM')!.toString('latin1', 0, 1)}\n`);
      else if (id && !['CELL', 'DIAL', 'INFO', 'LAND', 'PGRD', 'GMST'].includes(rec.type)) blocks.push(`I ${id}\n`);
      const own = zstr(sub(rec, 'SCRI')).toLowerCase();
      if (own && (rec.type === 'ACTI' || rec.type === 'DOOR')) byScript.set(own, (byScript.get(own) ?? new Set()).add(id.toLowerCase()));
    }
  }
  for (const name of byScript.keys()) { const t = texts.get(name); if (t) blocks.push(`S ${name} ${Buffer.byteLength(t, 'latin1')}\n${t}\n`); }
  const cases = ['', 'stronghold=1', 'stronghold=2', 'stronghold=3', 'stronghold=4', 'stronghold=5', 'stronghold=6', 'colonystate=3', 'colonystate=22',
    'j:bm_smugglers=93', 'j:c3_destroydagoth=20'];
  const at = new Map(judge(blocks.join(''), cases).map((v, i) => [cases[i]!, v]));
  if (process.env.DISTPHASE_LIST) for (const [k, v] of at) console.log(k || 'fresh', [...v].map(([n, x]) => `${n}:${x.state}${x.why ? `(${x.why})` : ''}`).join(' '));
  const state = (c: string, s: string) => at.get(c)!.get(s)?.state;
  const stages = ['strong1_construct', 'strong1_only', 'strong1', 'strong1_complete', 'strong2_construct', 'strong2_only', 'strong2',
    'strong2_complete', 'strong3_construct', 'strong3', 'strong3_complete'];
  for (const s of stages) assert.equal(state('', s), 'hidden', `${s}: no stronghold yet, nothing stands there`);
  const standing = (c: string) => stages.filter((s) => state(c, s) !== 'hidden');
  assert.deepEqual(standing('stronghold=1'), ['strong1_construct', 'strong1']);
  assert.ok(standing('stronghold=3').includes('strong2_construct') && !standing('stronghold=3').includes('strong1_only') && !standing('stronghold=3').includes('strong3'));
  assert.ok(standing('stronghold=6').includes('strong3') && !standing('stronghold=6').some((s) => s.endsWith('_construct')), 'finished: no scaffold is left');
  for (const s of ['colony_e_1_f', 'colony_e_2_f', 'colony_e_3_f', 'colony_e_4_f', 'colonydock', 'colonyshipwreck']) assert.equal(state('', s), 'hidden', s);
  assert.equal(state('colonystate=3', 'colony_e_1_f'), 'shown');
  assert.equal(state('', 'colony_d_1_i'), 'unsettled', 'the forest stands until the colony is founded');
  assert.equal(state('colonystate=3', 'colony_d_1_i'), 'hidden');
  assert.equal(state('', 'fortdisablescript'), 'shown', 'Fort Frostmoth is whole before the attack');
  assert.equal(state('', 'fortenablescript'), 'hidden');
  assert.equal(state('j:bm_smugglers=93', 'fortdisablescript'), 'hidden');
  assert.equal(state('j:bm_smugglers=93', 'fortenablescript'), 'shown');
  assert.notEqual(state('', 'ghostfencescript'), 'hidden', 'the Ghostfence stands');
  assert.equal(state('j:c3_destroydagoth=20', 'ghostfencescript'), 'hidden', 'and falls with Dagoth Ur');
});
