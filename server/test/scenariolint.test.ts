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
//   death    sethp:0 kills nobody under a simulator: it rules the bars and the server takes no page's word for a death (s2187, twice).
//            Damage, or the line `Player->ModCurrentHealth -1000` (OT3-622), does;
//   limits   the test server pins [limits] loginPerMinPerIp and maxConnsPerIp over a scenario's rules (s1720);
//   command  a cmd() head no Lua script handles is dropped without a word;
//   relog    relogFresh() with a label no client was launched with signs in ANOTHER account: nothing to restore (s1609);
//   cast     prepareCast() raises the skill its caller names; the wrong school leaves the cast to fizzle (s1608; OMW_MWDATA);
//   event    srvEvents()/srvMatching() read the EVENT NAME of a server line, not its text: a name or pattern no event has is
//            never found, and "none was found" then passes on anything (s2041 asked for the peer's printed words);
//   state    a window.omw.state field that nothing writes is undefined for good: a wait on it can only time out (s1942 and
//            the first draft of s2158 waited for state.health);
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
/** A player killed by the page's own zero under a server-managed peer. */
export const deathBugsOf = (src: string): string[] => {
  const s = codeOf(src);
  return /export const managedPeer = true/.test(s) ? [...s.matchAll(/['"`]sethp:0['"`]/g)].map((m) => lineAt(s, m.index)) : [];
};
/** A console read of a tag only the page's append() prints: lines(c) (_wgproof.mjs) on one line with the tag, or
 *  logMatches() in a file that never reads #log. */
export function pageLogBugsOf(src: string, pageOnly: string[]): string[] {
  const s = codeOf(src);
  const read = s.split('\n').filter((l) => /(?<![\w.])lines\(\w+\)/.test(l) && pageOnly.some((t) => l.includes(`[${t}]`)));
  if (read.length) return read.map((l) => l.trim());
  if (/getElementById\(\\?["']log\\?["']\)|\bpageLines\(/.test(s)) return [];
  return [...s.matchAll(/logMatches\(\s*(\/(?:\\.|[^/\n])+\/)/g)].map((m) => m[1]!).filter((re) => pageOnly.some((t) => re.includes(`\\[${t}\\]`)));
}
/** A coordinate taken from another with no space and no parentheses: a negative one makes `p.x--18400`, a syntax error on the page, and the wait
 *  runs out whatever happens there (s2210 on 65b8c54f, 24 December). */
export const minusBugsOf = (src: string): string[] => [...codeOf(src).matchAll(/\.[xyz]-\$\{[^}]*\}/g)].map((m) => m[0]);
/** A limit set to bind (under 100): the pinned value wins and nothing is limited. Raising one is only redundant. */
export const limitBugsOf = (src: string): string[] =>
  [...codeOf(src).matchAll(/(?:loginPerMinPerIp|maxConnsPerIp)\s*=\s*(\d+)/g)].filter((m) => Number(m[1]) < 100).map((m) => m[0]);
/** relogFresh labels no client of the file has: neither written anywhere else nor '<tag>-a' of a pair(ctx, '<tag>'). */
export function relogBugsOf(src: string): string[] {
  const s = codeOf(src), call = /relogFresh\(ctx, [^,]+, '([^']+)'/g, rest = s.replace(call, '');
  return [...s.matchAll(call)].map((m) => m[1]!).filter((l) => !rest.includes(`'${l}'`) && !(/-[a-d]$/.test(l) && rest.includes(`'${l.slice(0, -2)}'`)));
}
/** Every quoted dotted name in the server's source: its events and more, which is the safe side. */
export const eventNamesOf = (src: string): string[] => [...src.matchAll(/['"`]([a-z]\w*(?:\.\w+)+)['"`]/g)].map((m) => m[1]!);
/** srvEvents names and srvMatching patterns that no such name answers to. */
export function eventBugsOf(src: string, names: Set<string>): string[] {
  const s = codeOf(src), all = [...names];
  return [...[...s.matchAll(/srvEvents\(\s*\w+\s*,\s*'([^']+)'/g)].filter((m) => !names.has(m[1]!)).map((m) => m[1]!),
    ...[...s.matchAll(/srvMatching\(\s*\w+\s*,\s*\/((?:\\.|[^/\n])+)\/(\w*)/g)].filter((m) => { const re = new RegExp(m[1]!, m[2]); return !all.some((n) => re.test(n)); }).map((m) => `/${m[1]}/`)];
}
/** [spell, skill] of every prepareCast whose spell is a literal or a constant of the file or of _spell.mjs. */
export function castsOf(src: string, lib = ''): [string, string][] {
  const s = codeOf(src), text = `${s}\n${codeOf(lib)}`;
  return [...s.matchAll(/prepareCast\([\w.]+, ctx, ('[^']+'|\w+), '(\w+)'/g)].flatMap((m): [string, string][] => {
    const id = m[1]!.startsWith("'") ? m[1]!.slice(1, -1) : new RegExp(`\\b${m[1]} = '([^']+)'`).exec(text)?.[1];
    return id ? [[id.toLowerCase(), m[2]!]] : [];
  });
}
/** The window.omw.state fields a scenario reads by name: directly, through mirror() / hasExpr() (_journey.mjs), or through
 *  a reader of its own, `const st = (c, k) => ... window.omw.state[${...}]`. */
export function stateReadsOf(src: string): string[] {
  const s = codeOf(src);
  const own = [...s.matchAll(/\bconst (\w+) = (?:async )?\(c, (\w+)\) =>[^\n]*omw\.state\[\$\{JSON\.stringify\(\2\)\}\]/g)].map((m) => m[1]!);
  return [...new Set([...s.matchAll(/\bomw\.state\.(\w+)/g), ...s.matchAll(/\bomw\.state\[['"](\w+)['"]\]/g), ...s.matchAll(/\bhasExpr\('(\w+)'/g),
    ...s.matchAll(new RegExp(`\\b(?:${['mirror', ...own].join('|')})\\([\\w.]+, '(\\w+)'`, 'g'))].map((m) => m[1]!))];
}
/** The fields Lua files: mp.set('x', ...), pcall(mp.set, 'x', ...), set(a and 'x' or 'y', ...), a module's own tell('x', ...). */
export const luaStateOf = (lua: string): string[] => [...lua.replace(/--[^\n]*/g, '').matchAll(/\b(?:set|tell|mirror)\s*[(,]([^\n]{0,120})/g)]
  .flatMap((m) => [...m[1]!.matchAll(/'(\w+)'/g)].map((k) => k[1]!));
/** The fields the page, the engine's inline JavaScript or a scenario itself assigns. */
export const jsStateOf = (src: string): string[] =>
  [...codeOf(src).matchAll(/\bstate(?:\.(\w+)|\[['"](\w+)['"]\])\s*=(?!=)/g)].map((m) => (m[1] ?? m[2])!);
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
  assert.deepEqual(minusBugsOf('Math.hypot(p.x-${from.x},p.y-(${from.y}),p.z - ${from.z})'), ['.x-${from.x}']);
  assert.deepEqual(relogBugsOf("await ctx.launchClient('cl-a', '', B); a = await relogFresh(ctx, a, 'cl-a2', B);"), ['cl-a2']);
  assert.deepEqual(relogBugsOf("await pair(ctx, 'cf', R); b = await relogFresh(ctx, b, 'cf-b', B); await relogFresh(ctx, b, 'cf-b', B);"), []);
  assert.deepEqual(castsOf("const SPELL = 'Absorb Health';\nawait prepareCast(a, ctx, SPELL, 'destruction'); prepareCast(b, ctx, BITE, 'x');", "export const BITE = 'fire bite';"),
    [['absorb health', 'destruction'], ['fire bite', 'x']]);
  assert.deepEqual(headsOf('a.cmd(`quest:${q}:10`); b.cmd("stuck"); // c.cmd("no")'), ['quest', 'stuck']);
  assert.deepEqual(stateReadsOf("const st = (c, k) => c.eval(`String(window.omw.state[${JSON.stringify(k)}]||\"\")`);\nawait a.waitFor('Number(window.omw.state.health ?? 0) > 0');\n"
    + "await mirror(a, 'party'); hasExpr('globalVars', 'x', 1); await st(b, 'cell'); // window.omw.state.nothing"), ['health', 'globalVars', 'party', 'cell']);
  assert.deepEqual(luaStateOf("mp.set('selfStats', s) -- mp.set('health', 1)\npcall(mp.set, 'projSent', n)\nmp.set(all and 'itemStates' or 'itemState', x)"), ['selfStats', 'projSent', 'itemStates', 'itemState']);
  assert.deepEqual(jsStateOf("w.omw.state.wgframes = n; if (window.omw.state.health === 3) x(); window.omw.state['booted'] = 1; // state.no = 1"), ['wgframes', 'booted']);
  const names = new Set(eventNamesOf("log('info', 'state.peer_effects', {}); log(level, 'simpeer.output', { key })"));
  assert.deepEqual(eventBugsOf("srvMatching(ctx, /fell out of the world/); srvEvents(ctx, 'state.gone'); srvMatching(ctx, /^state\\./); srvEvents(ctx, 'simpeer.output')", names),
    ['state.gone', '/fell out of the world/']);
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

test('death: nobody dies by sethp:0 where a simulator rules the bars', { skip }, () => {
  assert.equal(deathBugsOf("export const managedPeer = true;\nawait a.cmd('sethp:0');").length, 1);
  assert.equal(deathBugsOf("export const managedPeer = true;\nawait a.cmd('sethp:0.5'); // 'sethp:0'").length, 0);
  assert.equal(deathBugsOf("await a.cmd('sethp:0');").length, 0);
  assert.deepEqual(flagged(deathBugsOf, {}), []);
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

test('minus: a coordinate is taken off in parentheses or with a space', { skip }, () => {
  assert.deepEqual(flagged(minusBugsOf), []);
});
test('limits: no scenario sets a limit the test server pins', { skip }, () => {
  assert.deepEqual(flagged(limitBugsOf), [], 'use serverEnv HARNESS_LOGIN_PER_MIN (src/testhost.ts)');
});

test('relog: a client signs in again under the label it was launched with', { skip }, () => {
  assert.deepEqual(flagged(relogBugsOf), []);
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

test('state: every window.omw.state field a scenario reads has a writer', { skip: skip || !existsSync(LUA) || !existsSync(join(ROOT, 'play', 'index.html')) }, () => {
  const written = new Set(readdirSync(LUA).filter((f) => f.endsWith('.lua')).flatMap((f) => luaStateOf(readFileSync(join(LUA, f), 'utf8'))));
  const under = (dir: string, ext: RegExp) => (existsSync(join(ROOT, dir)) ? readdirSync(join(ROOT, dir), { recursive: true }).map(String).filter((f) => ext.test(f)).map((f) => join(dir, f)) : []);
  const js = [...readdirSync(join(ROOT, 'play')).filter((f) => /\.(?:html|js)$/.test(f) && !/^openmw\./.test(f)).map((f) => join('play', f)),
    ...readdirSync(join(ROOT, 'wasm-build')).filter((f) => /\.m?js$/.test(f)).map((f) => join('wasm-build', f)),
    ...under('openmw/apps/openmw', /\.[ch]pp$/), ...files.map((f) => join('wasm-build', 'mp-scenarios', f))];
  for (const f of js) for (const k of jsStateOf(read(f))) written.add(k);
  assert.ok(written.has('selfStats') && written.has('actorProbe') && written.has('state'), `${written.size} fields`);
  assert.ok(!written.has('health'));
  for (const k of ['party', 'compass', 'revive', 'giveup']) written.add(`hud_${k}`); // player.lua: mp.set('hud_' .. w, ...)
  // Read for a log line only, or with another field to fall back on: nothing waits for it. "<scenario>:<field>".
  const harmless = new Set(['s22:dead', 's782:dead', 's782:selfDead', 's932:fps', 's93:name', 's99:openChat', 's340:phase', 's446:weather', 's446:weatherNow',
    's743:playerName', 's871:selfName', 's740:netview', 's740:hud_net']); // s740 asks that they are absent
  assert.deepEqual(files.flatMap((f) => stateReadsOf(src.get(f)!).filter((k) => !written.has(k) && !harmless.has(`${f.split('-')[0]}:${k}`)).map((k) => `${f}: ${k}`)), []);
});

// INFO ids (17-21 digits, exact as strings) and content ref keys "c:<refnum>:<file>" of the vanilla order.
const MW = process.env.OMW_MWDATA ?? '';
const ESMS = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
test('event: every server event a scenario asks for is one the server can log', { skip }, () => {
  const src = join(ROOT, 'server', 'src');
  const names = new Set(readdirSync(src, { recursive: true }).map(String).filter((f) => f.endsWith('.ts')).flatMap((f) => eventNamesOf(readFileSync(join(src, f), 'utf8'))));
  const bad = readdirSync(DIR).filter((f) => f.endsWith('.mjs')).flatMap((f) => eventBugsOf(readFileSync(join(DIR, f), 'utf8'), names).map((b) => `${f}: ${b}`));
  assert.deepEqual(bad, []);
});

test('content: every INFO id, ref key and cast school matches the retail data', { skip: skip || !MW || !ESMS.every((f) => existsSync(join(MW, f))) }, async () => {
  const { readRecords, sub, zstr } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'esm-reader.mjs')).href) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; sub: (r: unknown, t: string) => Buffer; zstr: (b: Buffer) => string };
  const SCHOOLS = ['alteration', 'conjuration', 'destruction', 'illusion', 'mysticism', 'restoration'];
  const infos = new Set<string>(), refs = new Set<string>(), schoolOf = new Map<number, string>(), effects = new Map<string, number[]>();
  for (const [fi, f] of ESMS.entries()) for (const r of readRecords(join(MW, f))) {
    if (r.type === 'INFO') infos.add(zstr(sub(r, 'INAM')));
    if (r.type === 'MGEF') schoolOf.set(sub(r, 'INDX').readInt32LE(0), SCHOOLS[sub(r, 'MEDT').readInt32LE(0)]!);
    if (r.type === 'SPEL' && sub(r, 'SPDT').readInt32LE(0) === 0) // a spell; a power needs no skill
      effects.set(zstr(sub(r, 'NAME')).toLowerCase(), r.subs.filter(([k]) => k === 'ENAM').map(([, b]) => b.readInt16LE(0)));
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
  const lib = src.get('_spell.mjs')!;
  assert.ok(files.flatMap((f) => castsOf(src.get(f)!, lib)).filter(([id]) => effects.has(id)).length > 10, 'the casts are found');
  assert.deepEqual(flagged((s) => castsOf(s, lib).filter(([id, skill]) => effects.has(id) && !effects.get(id)!.some((e) => schoolOf.get(e) === skill))
    .map(([id, skill]) => `"${id}" is not cast by ${skill}`)), []);
});
