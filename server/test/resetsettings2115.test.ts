// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2115: starting over with the original settings. Online the game's address is bare and a reload puts the world back
// from this tab's memory, but only when nothing followed the "?": with resetcfg=1 added by hand the world was gone. The page's
// own pieces run here: the reload, the reset where the store is read, and the two lines on the error screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PAGE = join(process.cwd(), '..', 'play', 'index.html');
const skip = existsSync(PAGE) ? false : 'play/ is not in this build context';
const html = (): string => readFileSync(PAGE, 'utf8');
function cut(a: string, b: string, from = 0): string {
  const h = html(), i = h.indexOf(a, from), j = h.indexOf(b, i);
  assert.ok(i > 0 && j > i, `${a} .. ${b} is in the page`);
  return h.slice(i, j);
}
const loc = (search: string, hash = ''): Record<string, string> => ({ pathname: '/index.html', search, hash });
const historyOf = (l: Record<string, string>) => ({ replaceState(_s: null, _t: string, u: string) {
  const m = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(u)!; l.pathname = m[1]!; l.search = m[2] ?? ''; l.hash = m[3] ?? ''; } });

const FRAG = 'mwdata=1&mp=ws%3A%2F%2Fh%2Fw%2Fvvardenfell&mpaccount=a1&mpchar=c1&mpnew=1';
function reload(search: string): string {
  const h = html(), at = h.indexOf("sessionStorage.getItem('opentes3:bootfrag')");
  const keep = h.indexOf('/*KEEPWORLD*/'); // not in the page before the finding
  const start = keep > 0 ? keep : h.lastIndexOf('try {', at), end = h.indexOf('} catch (e) {}\n if (location.pathname', at);
  assert.ok(start > 0 && end > at, 'the reload block is in the page');
  const l = loc(search);
  vm.runInNewContext(h.slice(start, end) + '} catch (e) {}', { location: l, history: historyOf(l), sessionStorage: { getItem: (k: string) => (k === 'opentes3:bootfrag' ? FRAG : null) }, decodeURIComponent });
  return l.hash!;
}

test('a reload of the online game keeps the world with a support switch in the address', { skip }, () => {
  for (const q of ['', '?resetcfg=1', '?tier=low', '?renderer=webgl2', '?tier=low&resetcfg=1']) assert.equal(reload(q), `#${FRAG}`, q || 'bare');
});

test('an address that chose another game does not bring the world back', { skip }, () => {
  for (const q of ['?nomw', '?src=local', '?src=hosted&resetcfg=1', '?start=Balmora', '?resetcfg=1&nomw', '?tier=low&safe=1']) assert.equal(reload(q), '', q);
});

// The reset as it stands where the store has been read, over a store with everything a player has.
function reset(l: Record<string, string>, root: string, failed = false) {
  const block = cut("var ucfg = __userRoot + '/config/openmw/settings.cfg';\n                 if (/[?&]resetcfg", '} else if (/[?&]aa=') + '}';
  const files: Record<string, string> = { [`${root}/config/openmw/settings.cfg`]: '[Video]\nfield of view = 110\n', [`${root}/config/openmw/openmw.cfg`]: 'c',
    [`${root}/config/openmw/input_v3.xml`]: 'keys', [`${root}/config/openmw/player_storage.bin`]: 'p', [`${root}/data-home/openmw/saves/Ann/1.omwsave`]: 'save' };
  const before = { ...files };
  const no = new Proxy({}, { get() { throw new Error('the reset touched the browser\'s own store (the login)'); } });
  const FS = new Proxy({ analyzePath: (p: string) => ({ exists: p in files }), unlink: (p: string) => { delete files[p]; } } as Record<string, unknown>,
    { get(t, k: string) { if (!(k in t)) throw new Error(`FS.${k}`); return t[k]; } });
  vm.runInNewContext(cut('/*RESETCFG*/', '/*END RESETCFG*/') + block, { __userRoot: root, FS, location: l, history: historyOf(l), stored: { failed }, append() {}, sessionStorage: no, localStorage: no, indexedDB: no, document: no });
  return Object.keys(before).filter((k) => files[k] !== before[k]).map((k) => k.slice(root.length));
}

test('only the settings go: keys, characters, saves and login stay; and it happens once', { skip }, () => {
  for (const [root, search, after, hash] of [['/userdata', '?resetcfg=1', '', ''], ['/userdata-sp', '?src=hosted&resetcfg=1', '?src=hosted', '#mwdata=1'], ['/userdata-sp', '?resetcfg=1&nomw', '?nomw', '']] as const) {
    const l = loc(search, hash);
    assert.deepEqual(reset(l, root), ['/config/openmw/settings.cfg'], search);
    assert.deepEqual([l.search, l.hash], [after, hash], 'the switch is gone from the address, the rest is as it was');
  }
  const l = loc('?resetcfg=1');
  reset(l, '/userdata', true);
  assert.equal(l.search, '?resetcfg=1', 'the store could not be read: the next start tries again');
  assert.deepEqual(reset(loc(''), '/userdata'), [], 'and without the switch nothing goes');
});

type Node = Record<string, any>;
function lines(l: Record<string, string>): { text: string; href: string; leave: () => boolean } | null {
  const node = (tag: string): Node => ({ tag, kids: [] as Node[], on: {} as Record<string, () => void>, appendChild(n: Node) { this.kids.push(n); }, addEventListener(t: string, f: () => void) { this.on[t] = f; } });
  const window: Node = {}, doc = { createElement: node, createTextNode: (t: string) => ({ tag: '', textContent: t, kids: [] }) };
  const p = vm.runInNewContext(`${cut('/*RESETCFG*/', '/*END RESETCFG*/')};omwResetLines(doc, l)`, { doc, l, window }) as Node | null;
  if (!p) return null;
  const a = p.kids.find((n: Node) => n.tag === 'a')!;
  return { text: p.kids.map((n: Node) => (n.tag === 'br' ? '\n' : n.textContent)).join(''), href: a.href, leave: () => { a.on.click(); return window.__omwAllowLeave === true; } };
}

test('the error screen of a game that does not start or breaks says it in two lines', { skip }, () => {
  const online = lines(loc(''))!;
  assert.equal(online.text, 'If this happens every time, reset the settings.\nYour keys, characters, saves and login stay as they are.');
  assert.equal(online.href, '/index.html?resetcfg=1');
  assert.ok(online.leave(), 'and the way out asks no question');
  assert.equal(lines(loc('?src=hosted', '#mwdata=1'))!.href, '/index.html?src=hosted&resetcfg=1#mwdata=1');
  assert.equal(lines(loc('?resetcfg=1')), null, 'not again on a start that already was one');
  const h = html(), calls = h.split("fatalOverlay('").slice(1).map((c) => c.slice(0, c.indexOf(');\n')));
  const withLines = calls.filter((c) => /reset: true/.test(c)).map((c) => c.slice(0, c.indexOf("'")));
  assert.deepEqual(withLines, ['The game ran out of memory', 'The game hit a fatal error', 'The game engine crashed', 'The game did not finish starting']);
});
