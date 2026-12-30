// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1769: THE LOG DID NOT SAY WHICH FILE THE GAME STOOD STILL FOR. The page's half (streamfs.js stops and waits, the real file
// run in a page without a worker, where every read is the page's own request on a simulated line; index.html WAITS) and the server's
// (observeClientFileWaits), which reads what the page wrote.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { bsa } from './streamfsgame';
import { clientLogLevel } from '../src/core/clientquirks';
import { metrics } from '../src/metrics';
import { observeClientFileWaits } from '../src/net/http';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const skip = existsSync(join(ROOT, 'play', 'index.html')) ? false : 'play/ is not in this build context';
type Any = any;

/** Each read of a new 2 MB piece takes `line.ms`. */
function page() {
  let now = 1000;
  const line = { ms: 400 }, files = new Map<string, Uint8Array>();
  class XHR {
    status = 0; responseText = ''; url = ''; range = [0, 0];
    open(_m: string, url: string) { this.url = decodeURIComponent(new URL(url, 'https://play.example/').pathname).slice(1); }
    setRequestHeader(_k: string, v: string) { this.range = /(\d+)-(\d+)/.exec(v)!.slice(1).map(Number); }
    overrideMimeType() {}
    send() { now += line.ms; this.status = 206; this.responseText = Buffer.from(files.get(this.url)!.slice(this.range[0], this.range[1]! + 1)).toString('latin1'); }
  }
  class FakeWorker { onmessage = null; onerror = null; onmessageerror = null; postMessage() {} }
  const location = { href: 'https://play.example/', origin: 'https://play.example', search: '?bites=0' };
  const shipped: string[] = [], hides: (() => void)[] = [];
  const window: Any = { location, __omwBoot: {}, __omwShipLog: (t: string) => shipped.push(t), addEventListener: (t: string, f: () => void, capture: boolean) => { assert.ok(t === 'pagehide' && capture); hides.push(f); } };
  const ctx = vm.createContext({ window, self: { crossOriginIsolated: true }, location, navigator: {}, Worker: FakeWorker, XMLHttpRequest: XHR, Blob: class {},
    URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }), SharedArrayBuffer, Atomics, Int32Array, Uint8Array, Float64Array, DataView,
    performance: { now: () => (now += 0.01) }, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, console,
    FS: { createFile: (_d: string, name: string) => ({ name, node_ops: { getattr: () => ({}) }, stream_ops: {} }), ErrnoError: class {} } });
  vm.runInContext(read('play/streamfs.js'), ctx);
  const SF = window.StreamFS;
  SF.init();
  const block = /\/\*WAITS\*\/([\s\S]*?)\/\*END WAITS\*\//.exec(read('play/index.html'));
  assert.ok(block, 'the WAITS block is gone');
  const W = vm.runInContext(`(function(){ var StreamFS = window.StreamFS; ${block[1]!}\n return { omwStops: omwStops, omwWaits: omwWaits, omwWaited: typeof omwWaited === 'function' ? omwWaited : null }; })()`, ctx);
  const nodes = new Map<string, Any>();
  const mount = (path: string, bytes: Uint8Array) => { files.set(path.slice(1), bytes); nodes.set(path, SF.mount(path, path.slice(1), bytes.length)); };
  return { SF, W, window, line, shipped, mount, nodes, hide: () => hides.forEach((f) => f()), later: (s: number) => { now += s * 1000; }, now: () => now,
    read: (path: string, at = 0, n = 16) => { const b = new Uint8Array(n); nodes.get(path).stream_ops.read({ node: nodes.get(path) }, b, 0, n, at); return b; } };
}

/** A page whose reader has found that there is no worker; what that cost is told and forgotten. */
function game() {
  const g = page();
  g.mount('/mwdata/first.txt', new Uint8Array(32));
  g.read('/mwdata/first.txt');
  g.SF.stops(); g.SF.waits('start');
  return g;
}
const big = (n = 1) => new Uint8Array(n * 2 * 1024 * 1024);

test('1769: the stops of a window go into its telemetry line: moment, length, reads, asked for early, file', { skip }, () => {
  const g = game();
  g.mount('/mwdata/Morrowind.bsa', bsa({ 'textures/Tx_Rock 01.dds': new Uint8Array(500), 'meshes/r/rat.nif': big(2), 'sound/x.wav': new Uint8Array(9) }));
  g.mount('/mwdata/Sound/Cr/rat/moan.wav', new Uint8Array(900));
  g.window.__omwBoot = { firstFrame: 1, released: g.now() };
  g.SF.frame();
  assert.equal(g.SF.stops(), '', 'nothing stood still');
  // Before a prefetch has read the archive's directory, the archive is the name: asking reads nothing.
  g.read('/mwdata/Morrowind.bsa', 0);
  assert.match(g.SF.stops(), /,net,morrowind\.bsa$/);
  assert.equal(g.SF.stops(), '');
  g.SF.packed(/^sound/); g.SF.stops();

  g.later(30); g.read('/mwdata/Morrowind.bsa', 3 * 1024 * 1024);
  assert.match(g.SF.stops(), /^ stops=1\/40\d:start3\d,40\d,1,0,net,meshes\/r\/rat\.nif$/);
  assert.equal(g.SF.stops(), '', 'told once');

  // Two short reads in one frame are one stop, in two frames none.
  g.line.ms = 200; g.later(200); g.window.__omwCellAt = g.now(); g.later(4); g.SF.frame();
  for (const p of ['a', 'b', 'c', 'd']) g.mount(`/mwdata/Textures/${p}.dds`, new Uint8Array(50));
  g.read('/mwdata/Textures/a.dds'); g.SF.frame(); g.read('/mwdata/Textures/b.dds');
  assert.equal(g.SF.stops(), '');
  g.SF.frame(); g.read('/mwdata/Textures/c.dds'); g.line.ms = 250; g.read('/mwdata/Textures/d.dds');
  assert.match(g.SF.stops(), /^ stops=1\/45\d:cell[45],45\d,2,0,net,textures\/d\.dds$/);

  // Five in one window: all counted, the three longest named.
  g.later(60);
  for (let i = 1; i <= 5; i++) { g.mount(`/mwdata/Meshes/m${i}.nif`, new Uint8Array(50)); g.line.ms = i * 1000; g.SF.frame(); g.read(`/mwdata/Meshes/m${i}.nif`); }
  const s = g.SF.stops();
  assert.match(s, /^ stops=5\/1500\d:place\d+,500\d,1,0,net,meshes\/m5\.nif;place\d+,400\d,1,0,net,meshes\/m4\.nif;place\d+,300\d,1,0,net,meshes\/m3\.nif$/);
});

test('1769: a file of the player\'s own disk or a signed address is never named, a strange name stays one word', { skip }, () => {
  const g = game();
  g.window.__omwBoot = { firstFrame: 1, released: 1 };
  g.mount('/mwdata/Textures/Müller; stops=9/9:x, "q" ' + 'y'.repeat(90) + '.dds', new Uint8Array(50));
  g.read([...g.nodes.keys()].pop()!);
  const s: string = g.SF.stops(), name = s.split(',').pop()!;
  assert.match(s, /^ stops=1\/\d+:\S+$/);
  assert.match(name, /^[a-z0-9_.\/()-]{1,64}$/);
  assert.equal(observeClientFileWaits(`[telemetry] fps=1${s} cell=x`), 1);
  // mountLocal, mountBlob and an address with a signature.
  const src = read('play/streamfs.js');
  assert.equal(src.match(/S\.paths\.set\('id' \+ id, \[path, true\]\);/g)?.length, 2);
  srcMatch(src, /S\.paths\.set\(abs, \[path, !pkey\]\);/);
  srcMatch(src, /if \(own\) return 'own';/);
});

test('1769: the waits of the start are summed by kind, told when the loading screen goes, or when the player gives up', { skip }, () => {
  const g = game();
  g.mount('/mwdata/Morrowind.bsa', big(3)); g.mount('/mwdata/Morrowind.esm', new Uint8Array(90)); g.mount('/mwdata/Video/a.bik', new Uint8Array(90)); g.mount('/mwdata/Music/a.mp3', new Uint8Array(90));
  g.line.ms = 1000;
  for (let i = 0; i < 3; i++) g.read('/mwdata/Morrowind.bsa', i * 2 * 1024 * 1024);
  g.read('/mwdata/Morrowind.esm'); g.read('/mwdata/Music/a.mp3');
  g.window.__omwBoot.firstFrame = g.now();
  g.line.ms = 100; g.read('/mwdata/Video/a.bik');
  g.W.omwWaits('');
  assert.deepEqual(g.shipped, ['[sfs] waits part=start n=5 s=5.0 archive=3/3.0 content=1/1.0 sound=1/1.0 video=0/0.0 other=0/0.0 net=5/5.0',
    '[sfs] waits part=screen n=1 s=0.1 archive=0/0.0 content=0/0.0 sound=0/0.0 video=1/0.1 other=0/0.0 net=1/0.1']);
  g.W.omwWaits(''); assert.equal(g.shipped.length, 2, 'once');
  // In play, and the page is left within a window.
  g.window.__omwBoot.released = g.now(); g.SF.stops(); g.SF.frame(); g.shipped.length = 0;
  g.mount('/mwdata/Icons/k.dds', new Uint8Array(20)); g.line.ms = 700; g.read('/mwdata/Icons/k.dds'); g.hide();
  assert.equal(g.shipped.length, 2);
  assert.match(g.shipped[0]!, /^\[sfs\] waits part=play n=1 s=0\.7 .* other=1\/0\.7 net=1\/0\.7$/);
  assert.match(g.shipped[1]!, /^\[sfs\] last stops=1\/70\d:start[01],70\d,1,0,net,icons\/k\.dds$/);
  // Given up behind the loading screen.
  const b = game(); b.mount('/mwdata/Tribunal.esm', new Uint8Array(20)); b.read('/mwdata/Tribunal.esm'); b.hide();
  assert.match(b.shipped[0]!, /^\[sfs\] waits part=start .* left=1$/);
  for (const l of [...g.shipped, ...b.shipped]) { assert.equal(clientLogLevel(l), 'info'); assert.ok(observeClientFileWaits(l) > 0, l); }
});

test('1769: the page puts them where they are read: the telemetry line, the end of the loading screen, a cell load', { skip }, () => {
  const html = read('play/index.html'), sfs = read('play/streamfs.js');
  srcMatch(html, /\+ held\.take\(\)[^\n]*\n\s*\+ omwStops\(\)\n/); // OT3-3534: behind what explains a long frame, before the looks
  srcMatch(html, /'\[boot\] ' \+ Object\.keys\(B\)[^\n]*\n\s*omwWaits\(''\);/);
  srcMatch(html, /if \(mode === 1 \|\| mode === 4\) window\.__omwCellAt = performance\.now\(\);/);
  // Every script of the page still parses (a merge once left its marks in the telemetry line).
  const scripts = [...html.matchAll(/<script(?![^>]*\b(?:src|type)=)[^>]*>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length > 0);
  for (const [i, m] of scripts.entries()) assert.doesNotThrow(() => new vm.Script(m[1]!), `inline script ${i}`);
  // Wherever a finished read is counted, it is noted.
  assert.equal(sfs.match(/ST\.misses\+\+/g)?.length, sfs.match(/^ +noteWait\(waited, /gm)?.length);
});

// OT3-2210: the slow-read log ends after 30 lines a page and names none under 300 ms, so a ranking made from it was of the first minutes.
test('OT3-2210: every wait of a window is summed by kind of file, the short ones and those after the thirtieth too', { skip }, () => {
  const g = game();
  g.window.__omwBoot = { firstFrame: 1, released: 1 };
  const MB = 1024 * 1024, files: Record<string, Uint8Array> = { 'textures/tx_a.dds': big(), 'meshes/r/rat.nif': big(), 'meshes/r/rat.kf': big(), 'icons/k.dds': big() };
  g.mount('/mwdata/Morrowind.bsa', bsa(files));
  assert.equal(g.SF.waited(), '', 'what was before the first question is the start, which has its own line');
  // Its directory not read by a prefetch yet: the archive itself.
  g.line.ms = 100; g.read('/mwdata/Morrowind.bsa');
  assert.match(g.SF.waited(), /^ sfsWaited=archive:1\/10\d,net:1\/10\d$/);
  g.SF.packed(/^sound/); g.SF.waited();
  for (const at of [3, 5, 7]) { g.SF.frame(); g.read('/mwdata/Morrowind.bsa', at * MB); }
  assert.match(g.SF.waited(), /^ sfsWaited=tex:1\/10\d,mesh:2\/20\d,net:3\/30\d$/, 'what lies in an archive counts as what it is');
  assert.equal(g.SF.waited(), '', 'told once');
  assert.equal(g.SF.stops(), '', 'none of them was long enough to be named');
  // Forty voices, and one of each other kind: no limit.
  for (let i = 0; i < 40; i++) { g.mount(`/mwdata/Sound/Vo/a/${i}.mp3`, new Uint8Array(20)); g.SF.frame(); g.read(`/mwdata/Sound/Vo/a/${i}.mp3`); }
  for (const p of ['Sound/Fx/a.wav', 'Music/Explore/a.mp3', 'Video/a.bik', 'Tribunal.esm', 'Fonts/a.fnt']) { g.mount(`/mwdata/${p}`, new Uint8Array(20)); g.SF.frame(); g.read(`/mwdata/${p}`); }
  const all: string = g.W.omwWaited();
  assert.match(all, /^ sfsWaited=voice:40\/40\d\d,music:1\/10\d,sound:1\/10\d,video:1\/10\d,content:1\/10\d,other:1\/10\d,net:45\/45\d\d$/);
  assert.ok(all.length < 160, 'short: the server cuts a line at 2,000');
  // The window the page is left in.
  g.shipped.length = 0; g.mount('/mwdata/Textures/z.dds', new Uint8Array(20)); g.SF.frame(); g.read('/mwdata/Textures/z.dds'); g.hide();
  assert.match(g.shipped.at(-1)!, /^\[sfs\] last sfsWaited=tex:1\/10\d,net:1\/10\d$/);
});

test('OT3-2210: nobody asks in single player, so nothing is kept; a long window is folded up, not cut', { skip }, () => {
  const src = read('play/streamfs.js'), html = read('play/index.html');
  srcMatch(src, /each: null, sums: \{\}/);
  srcMatch(src, /if \(S\.each && S\.each\.push\(\[path, pos, ms, net\]\) > 4096\) sumWaits\(\);/);
  assert.equal(html.match(/omwWaited\(\)/g)?.length, 3, 'defined, on the telemetry line, and for the last window');
  srcMatch(html, /\+ omwStops\(\)\n\s*\+ omwWaited\(\)/);
  const g = game();
  g.window.__omwBoot = { firstFrame: 1, released: 1 };
  g.SF.waited(); g.line.ms = 1;
  for (let i = 0; i < 4200; i++) { g.mount(`/mwdata/Meshes/${i}.nif`, new Uint8Array(4)); g.read(`/mwdata/Meshes/${i}.nif`, 0, 4); }
  assert.match(g.SF.waited(), /^ sfsWaited=mesh:4200\/\d+,net:4200\/\d+$/);
});

test('1769: the server counts them by closed names and clamps what a stranger may post', () => {
  metrics.clientFileStops.reset(); metrics.clientFileWaits.reset();
  const line = '[telemetry] fps=9.0 worstFrameMs=2100 tier=low sfsMiss=3 stops=9/12000:place74,1240,3,0,net,textures/tx_rock.dds;cell2,590,11,1,dev,sound/cr/rat/moan.wav;start3,400,1,0,dev,own;place9,400,1,0,net,meshes/a.nif cell=Balmora';
  assert.equal(observeClientFileWaits(line), 3, 'three at most');
  assert.equal(observeClientFileWaits('[sfs] waits part=start n=41 s=63.2 archive=33/52.1 content=0/0.0 sound=2/0.4 video=0/0.0 other=6/10.7'), 5);
  for (const bad of ['chat: stops=1/400:place1,400,1,0,dev,own', '[telemetry] stops=1/400:evil1,400,1,0,dev,own', '[telemetry] stops=1/400:place1,400,1,0,dev,<b>', '[sfs] waits part=evil archive=1/2.0', '[telemetry] fps=60.0'])
    assert.equal(observeClientFileWaits(bad), 0, bad);
  observeClientFileWaits('[telemetry] stops=1/1:place1,99999999999,1,0,net,../../x/y');
  observeClientFileWaits('[sfs] waits part=play archive=1/99999999999.0');
  const out: string[] = [];
  metrics.clientFileStops.render(out); metrics.clientFileWaits.render(out);
  const text = out.join('\n');
  assert.doesNotMatch(text, /tx_rock|moan|99999999/);
  srcMatch(text, /asked="1",file="sound",from="dev",when="cell"/);
  srcMatch(text, /kind="archive",part="play"\} 3600/);
});
