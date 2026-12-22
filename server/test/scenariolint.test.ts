// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// SCENARIO MISTAKES THAT COST A RUN EACH, read off the harness's own text (OT3-1934). GPU runs are one at a time
// and minutes long; every rule here is a mistake a scenario made on its first run (or would have made):
//   leave    a scripted reload in a tab that was clicked opens the page's "Leave site?" dialog and freezes it for good
//            unless window.__omwAllowLeave is set first (s1713-s1715, through _wgproof.mjs reloadJoined);
//   frame    a fresh character's first frame is the first-join card, not the world (s1545, s1546, s1580);
//   peerlog  ctx.peerLogTail/peerLogFull are empty when the SERVER starts the peer (managedPeer): its lines are the
//            server's simpeer.output events, _phase.mjs peerLines(ctx) (s1580's contact check never ran);
//   pagelog  the page's append() writes #log and the server log, never the console: logMatches cannot see it (s1711);
//   limits   the test server pins [limits] loginPerMinPerIp and maxConnsPerIp over a scenario's rules (s1720);
//   command  a cmd() head no Lua script handles is dropped without a word;
//   content  an INFO id or a content ref key that is not in the retail data (with OMW_MWDATA only).
// Skips when the wasm-build tree is absent (the peer image's server/-only copy).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const skip = existsSync(DIR) ? false : 'wasm-build/ is not in this build context';
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');

/** The text without its comments (a `//` after `:` or a quote is a URL). */
export const codeOf = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\/])\/\/[^\n]*/g, '$1');

const CLICKS = /\.(?:dismissTour|click|clickAt|mouseHold)\s*(?:\?\.)?\(|\bfocus\(/;
const lineAt = (s: string, i: number) => s.slice(s.lastIndexOf('\n', i) + 1, (s.indexOf('\n', i) + 1 || s.length + 1) - 1).trim();

/** Scripted navigations that never lift the leave guard, in a file that also clicks or a library (its callers do). */
export function leaveBugsOf(src: string, library = false): string[] {
  const s = codeOf(src);
  if ((!library && !CLICKS.test(s)) || s.includes('__omwAllowLeave')) return [];
  return [...s.matchAll(/\blocation\.(?:reload\(|assign\(|replace\(|href\s*=[^=])/g)].map((m) => lineAt(s, m.index));
}
/** frameStats() (a judged frame) in a file that never closes the first-join card. */
export const frameBug = (src: string) => /\.frameStats\(/.test(codeOf(src)) && !/dismissTour|omw-tour/.test(codeOf(src));
/** The peer's log read from ctx under a server-managed peer. */
export function peerLogBugsOf(src: string): string[] {
  const s = codeOf(src);
  if (!/export const managedPeer = true/.test(s)) return [];
  return [...s.matchAll(/ctx\.peerLog(?:Tail|Full)/g)].map((m) => lineAt(s, m.index));
}
/** A console read of a tag only the page's append() prints: lines(c) (_wgproof.mjs) on one line with the tag, or
 *  logMatches() in a file that never reads #log. */
export function pageLogBugsOf(src: string, pageOnly: string[]): string[] {
  const s = codeOf(src);
  const read = s.split('\n').filter((l) => /(?<![\w.])lines\(\w+\)/.test(l) && pageOnly.some((t) => l.includes(`[${t}]`)));
  if (read.length) return read.map((l) => l.trim());
  if (/getElementById\(\\?["']log\\?["']\)|\bpageLines\(/.test(s)) return [];
  return [...s.matchAll(/logMatches\(\s*(\/(?:\\.|[^/\n])+\/)/g)].map((m) => m[1]!).filter((re) => pageOnly.some((t) => re.includes(`\\[${t}\\]`)));
}
/** A limit set to bind (under 100): the pinned value wins and nothing is limited. Raising one is only redundant. */
export const limitBugsOf = (src: string): string[] =>
  [...codeOf(src).matchAll(/(?:loginPerMinPerIp|maxConnsPerIp)\s*=\s*(\d+)/g)].filter((m) => Number(m[1]) < 100).map((m) => m[0]);
/** The heads of literal commands: c.cmd('head:...'), c.cmd(`head:${x}`). */
export const headsOf = (src: string): string[] => [...codeOf(src).matchAll(/\.cmd\(\s*['"`]([A-Za-z0-9_]+)/g)].map((m) => m[1]!);

test('the rules flag the old mistakes and pass the fixed forms', () => {
  const reload = "await c.eval('setTimeout(function(){ location.reload(); }, 50); 1');";
  assert.equal(leaveBugsOf(`await c.dismissTour?.();\n${reload}`).length, 1);
  assert.deepEqual(leaveBugsOf(`await c.dismissTour();\nawait c.eval('window.__omwAllowLeave = true');\n${reload}`), []);
  assert.deepEqual(leaveBugsOf(reload), [], 'no trusted click: the browser asks nothing');
  assert.equal(leaveBugsOf(reload, true).length, 1, 'a library reload runs in a tab its caller clicked');
  assert.deepEqual(leaveBugsOf(`await c.dismissTour();\nawait c.waitFor('location.href === "x"'); // location.reload() freezes`), []);
  assert.ok(frameBug('const f = await c.frameStats();'));
  assert.ok(!frameBug('await c.dismissTour();\nconst f = await c.frameStats();'));
  assert.equal(peerLogBugsOf("export const managedPeer = true;\nconst t = ctx.peerLogTail?.(9) ?? '';").length, 1);
  assert.deepEqual(peerLogBugsOf("const t = ctx.peerLogTail?.(9) ?? '';"), [], 'a hand-started peer has the log');
  assert.equal(pageLogBugsOf('c.logMatches(/\\[renderer\\] webgpu failed/)', ['renderer']).length, 1);
  assert.deepEqual(pageLogBugsOf('c.logMatches(/\\[gpu\\] error/)', ['renderer']), []);
  assert.equal(pageLogBugsOf("const p = await pageLines(c);\nlines(c).find((l) => l.includes('[renderer] webgpu failed'))", ['renderer']).length, 1);
  assert.deepEqual(pageLogBugsOf("(await pageLines(c)).find((l) => l.includes('[renderer] webgpu failed'))", ['renderer']), []);
  assert.deepEqual(pageLogBugsOf(`c.logMatches(/\\[renderer\\] x/); c.eval("document.getElementById('log').textContent")`, ['renderer']), []);
  assert.equal(limitBugsOf("export const serverRules = '[limits]\\nloginPerMinPerIp = 5\\n';").length, 1);
  assert.deepEqual(headsOf('a.cmd(`quest:${q}:10`); b.cmd("stuck"); // c.cmd("no")'), ['quest', 'stuck']);
});

const files = skip ? [] : readdirSync(DIR).filter((f) => f.endsWith('.mjs'));
const src = new Map(files.map((f) => [f, readFileSync(join(DIR, f), 'utf8')]));
const flagged = (bugs: (s: string, library: boolean) => string[], allow: Record<string, string> = {}) =>
  files.filter((f) => !(f.split('-')[0]! in allow)).flatMap((f) => bugs(src.get(f)!, f.startsWith('_')).map((b) => `${f}: ${b.slice(0, 160)}`));

test('leave: a scripted reload after a click lifts the page\'s leave guard', { skip }, () => {
  assert.deepEqual(flagged(leaveBugsOf, {
    s93: 'the admin dashboard has no leave guard', s176: 'the launcher page, no engine', s170: 'the launcher page, before the engine runs',
    s241: 'the launcher page, before the engine runs',
  }), []);
});

test('frame: a judged frame is taken after the first-join card is closed', { skip }, () => {
  assert.deepEqual(flagged((s) => (frameBug(s) ? ['frameStats() and no dismissTour()'] : []), {
    s1719: 'reads the loading picture on purpose, then only that frames are drawn',
  }).filter((l) => !l.startsWith('_')), []);
});

test('peerlog: a server-managed peer is read through peerLines(ctx)', { skip }, () => {
  assert.deepEqual(flagged(peerLogBugsOf, { s172: 'reads the server log beside it', s710: 'an extra line, never judged' }), []);
});

test('pagelog: a line only the page\'s append() prints is read from #log', { skip: skip || !existsSync(join(ROOT, 'play', 'index.html')) }, () => {
  const html = read('play', 'index.html');
  const tags = (re: RegExp) => new Set([...html.matchAll(re)].map((m) => m[1]!));
  const con = tags(/console\.\w+\(\s*['"`]\[([a-z][\w-]*)\]/g);
  // The engine, Lua or streamfs.js print these to the console as well.
  const engine = new Set(['net', 'gpu', 'tier', 'cfg', 'boot', 'sfs', 'pump', 'telemetry', 'mp']);
  const only = [...tags(/append\(\s*['"`]\[([a-z][\w-]*)\]/g)].filter((t) => !con.has(t) && !engine.has(t));
  assert.ok(only.includes('renderer'), `page-only tags: ${only.join(' ')}`);
  assert.deepEqual(flagged((s) => pageLogBugsOf(s, only)), []);
});

test('limits: no scenario sets a limit the test server pins', { skip }, () => {
  assert.deepEqual(flagged(limitBugsOf), [], 'use serverEnv HARNESS_LOGIN_PER_MIN (src/testhost.ts)');
});

const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp');
test('command: every cmd() head is handled by a client script', { skip: skip || !existsSync(LUA) }, () => {
  const lua = readdirSync(LUA).filter((f) => f.endsWith('.lua')).map((f) => readFileSync(join(LUA, f), 'utf8')).join('\n');
  const known = new Set([
    ...[...lua.matchAll(/cmd\s*==\s*'([^':]+)/g)].map((m) => m[1]!),
    ...[...lua.matchAll(/'\^\(?([A-Za-z0-9_]+)/g)].map((m) => m[1]!),
    'itemstates', // '^itemstate(s?):'
  ]);
  assert.ok(known.has('snapto') && known.has('quest'));
  assert.deepEqual(flagged((s) => headsOf(s).filter((h) => !known.has(h))), []);
});

// INFO ids (17-21 digits, exact as strings) and content ref keys "c:<refnum>:<file>" of the vanilla order.
const MW = process.env.OMW_MWDATA ?? '';
const ESMS = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
test('content: every INFO id and ref key exists in the retail data', { skip: skip || !MW || !ESMS.every((f) => existsSync(join(MW, f))) }, async () => {
  const { readRecords, sub, zstr } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'esm-reader.mjs')).href) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; sub: (r: unknown, t: string) => Buffer; zstr: (b: Buffer) => string };
  const infos = new Set<string>(), refs = new Set<string>();
  for (const [fi, f] of ESMS.entries()) for (const r of readRecords(join(MW, f))) {
    if (r.type === 'INFO') infos.add(zstr(sub(r, 'INAM')));
    if (r.type === 'CELL') for (const [k, b] of r.subs) if (k === 'FRMR') {
      const n = b.readUInt32LE(0);
      refs.add(`${n & 0xffffff}:${n >>> 24 === 0 ? fi : (n >>> 24) - 1}`);
    }
  }
  assert.ok(infos.size > 20_000 && refs.size > 300_000, `${infos.size} INFOs, ${refs.size} refs`);
  assert.deepEqual(flagged((s) => {
    const c = codeOf(s);
    return [...[...c.matchAll(/['"`|](\d{17,21})['"`|]/g)].map((m) => m[1]!).filter((i) => !infos.has(i)),
      // The file index counts from 0 (the ESM order) or from 1 (with the engine's builtin file first): either exists.
      ...[...c.matchAll(/\bc:(\d{2,}):(\d)\b/g)].filter((m) => !refs.has(`${m[1]}:${m[2]}`) && !refs.has(`${m[1]}:${Number(m[2]) - 1}`)).map((m) => m[0])];
  }), []);
});
