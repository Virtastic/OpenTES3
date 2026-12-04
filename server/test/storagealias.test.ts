// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-713 (rename phase 2): browser storage keys are opentes3* now, and the old omw* keys keep
// working (play/storagealias.js, the same file as server/web/storagealias.js). Nobody is signed
// out, no single-player bookkeeping is orphaned, and the readers that still use the old names
// (the engine's 'omwmp:resume', every harness scenario, a tab of the previous build) see the
// same values as the page.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const SERVER = join(import.meta.dirname, '..');
const REPO = join(SERVER, '..');
const WEB_COPY = join(SERVER, 'web', 'storagealias.js');
const PLAY_COPY = join(REPO, 'play', 'storagealias.js');
const noPlay = existsSync(join(REPO, 'play', 'index.html')) ? false : 'play/ is not in this copy of server/ (the peer image test stage)';
const SRC = readFileSync(WEB_COPY, 'utf8');

type Alias = { pair: (k: string) => [string, string] | null; install: (S: unknown) => boolean };

/** A Storage the way a browser has it: methods on the prototype, one shared class. */
function storageClass() {
  return class FakeStorage {
    m = new Map<string, string>();
    failOn = new Set<string>();
    getItem(k: string): string | null { return this.m.has(k) ? this.m.get(k)! : null; }
    setItem(k: string, v: string): void {
      if (this.failOn.has(k)) throw new Error('QuotaExceededError');
      this.m.set(k, String(v));
    }
    removeItem(k: string): void { this.m.delete(k); }
    get length(): number { return this.m.size; }
    key(i: number): string | null { return [...this.m.keys()][i] ?? null; }
  };
}

/** Loads the shim into a page-like context with its own Storage class; returns a local and a session store. */
function page() {
  const Storage = storageClass();
  const ctx: Record<string, unknown> = { Storage };
  ctx.window = ctx;
  vm.runInNewContext(SRC, ctx);
  return { ls: new Storage(), ss: new Storage(), alias: ctx.__opentes3StorageAlias as Alias, Storage };
}

test('the old key is read when the new one is absent: a returning player keeps everything', () => {
  const { ls, ss } = page();
  // As the previous build left them, written straight into the store.
  ls.m.set('omw.renderer', 'webgl2');
  ls.m.set('omw.sp.saveProfiles.mw', '{"a":1}');
  ls.m.set('omw_ss', '2');
  ss.m.set('omw-mp-session', '{"lockerToken":"L"}');
  assert.equal(ls.getItem('opentes3.renderer'), 'webgl2');
  assert.equal(ls.getItem('opentes3.sp.saveProfiles.mw'), '{"a":1}');
  assert.equal(ls.getItem('opentes3_ss'), '2');
  assert.equal(ss.getItem('opentes3-mp-session'), '{"lockerToken":"L"}', 'the launcher sign-in survives the rename');
});

test('a write goes to the new key and mirrors the old one; the new one wins on read', () => {
  const { ls } = page();
  ls.m.set('omw.renderer', 'webgl2');
  ls.setItem('opentes3.renderer', 'webgpu');
  assert.equal(ls.m.get('opentes3.renderer'), 'webgpu');
  assert.equal(ls.m.get('omw.renderer'), 'webgpu', 'a tab of the previous build (or a rollback) sees it');
  assert.equal(ls.getItem('omw.renderer'), 'webgpu');
  ls.m.set('omw.renderer', 'stale');
  assert.equal(ls.getItem('opentes3.renderer'), 'webgpu', 'the new key is authoritative');
});

test('either spelling, the same answer: the engine, the scenarios and the page agree', () => {
  const { ss } = page();
  // The engine (openmw.wasm EM_ASM) still writes and reads 'omwmp:resume'.
  ss.setItem('omwmp:resume', 'tok1');
  assert.equal(ss.getItem('opentes3:resume'), 'tok1', 'the page reads what the engine wrote');
  ss.setItem('opentes3:resume', 'tok2');
  assert.equal(ss.getItem('omwmp:resume'), 'tok2', 'the engine reads what the page wrote');
  // s170 reads the launcher's session and the boot fragment by their old names.
  ss.setItem('opentes3-mp-session', '{"lockerToken":"L2"}');
  ss.setItem('opentes3:bootfrag', 'mplocker=L2');
  assert.equal(ss.getItem('omw-mp-session'), '{"lockerToken":"L2"}');
  assert.equal(ss.getItem('omwmp:bootfrag'), 'mplocker=L2');
  // s93 seeds the dashboard token by its old name; app.js reads the new one.
  ss.setItem('omwmp_admin_token', 'adm');
  assert.equal(ss.getItem('opentes3_admin_token'), 'adm');
});

test('a delete removes both spellings, so a sign-out or a scrub cannot be undone by the other', () => {
  const { ss, ls } = page();
  ss.m.set('omwmp:resume', 'old'); ss.m.set('opentes3:resume', 'new');
  ss.removeItem('opentes3:resume');
  assert.equal(ss.getItem('opentes3:resume'), null);
  assert.equal(ss.m.size, 0);
  ls.m.set('omw.chooser.last', 'sp'); ls.m.set('opentes3.chooser.last', 'sp');
  ls.removeItem('omw.chooser.last');
  assert.equal(ls.m.size, 0);
});

test('keys outside the renamed families are untouched', () => {
  const { ls, alias } = page();
  ls.setItem('vtUpdBehind', '1');
  ls.setItem('__s303net', '[]');
  ls.setItem('AdminLTE:sidebar', 'x');
  assert.deepEqual([...ls.m.keys()], ['vtUpdBehind', '__s303net', 'AdminLTE:sidebar']);
  for (const k of ['omw_set_clipboard', 'omw', 'omw.', 'opentes3:', 'omwsp', 'sfs-chunks-v1']) assert.equal(alias.pair(k), null, k);
});

test('the pairs: each family maps one way and back, and the two exact keys are not the admin family', () => {
  const { alias } = page();
  const cases: [string, string][] = [
    ['omwmp:bootfrag', 'opentes3:bootfrag'], ['omwmp:resume', 'opentes3:resume'], ['omwmp:invite', 'opentes3:invite'],
    ['omwmp_admin_token', 'opentes3_admin_token'], ['omwmp_checklist_hidden', 'opentes3_checklist_hidden'],
    ['omw.sp.seeded.mw', 'opentes3.sp.seeded.mw'], ['omw.sp.migrated.v1', 'opentes3.sp.migrated.v1'], ['omw.hudParty', 'opentes3.hudParty'],
    ['omw-mp-session', 'opentes3-mp-session'], ['omw-mp-tour:char1', 'opentes3-mp-tour:char1'], ['omw-sso-rescues', 'opentes3-sso-rescues'],
    ['omw_ss', 'opentes3_ss'], ['omw_warm', 'opentes3_warm'],
  ];
  for (const [old, fresh] of cases) {
    assert.deepEqual([...alias.pair(old)!], [old, fresh], old);
    assert.deepEqual([...alias.pair(fresh)!], [old, fresh], fresh);
  }
});

test('a full store: the new key throws as before; a failed mirror does not', () => {
  const { ls } = page();
  ls.failOn.add('omw.plates');
  ls.setItem('opentes3.plates', '0');
  assert.equal(ls.getItem('opentes3.plates'), '0');
  ls.failOn.add('opentes3.touch');
  assert.throws(() => ls.setItem('omw.touch', '1'), /Quota/);
});

test('installing twice wraps once', () => {
  const { Storage, alias, ls } = page();
  assert.equal(alias.install(Storage), false, 'already installed');
  ls.setItem('opentes3.touch', '1');
  assert.deepEqual([...ls.m.keys()].sort(), ['omw.touch', 'opentes3.touch']);
  assert.equal(alias.install(undefined), false, 'no Storage (a worker, a VM): nothing to do');
});

test('the gateway copy and the page copy are the same file', { skip: noPlay }, () => {
  // The licence line differs by design (play/ is GPL, server/web/ AGPL: NOTICE); the code must not.
  const body = (x: string) => x.replace(/^\/\/ SPDX-License-Identifier: [^\n]*\n/m, '');
  assert.equal(body(readFileSync(PLAY_COPY, 'utf8')), body(SRC));
});

/** Index of the first <script ...> tag of an HTML text, and of the alias script's tag. */
function order(html: string, src: string): { first: number; alias: number } {
  return { first: html.search(/<script\b/), alias: html.indexOf(`<script src="${src}"></script>`) };
}

test('every page that touches storage loads the alias first, and the engine image ships it', { skip: noPlay }, () => {
  for (const f of ['index.html', 'launcher.html', 'mods.html']) {
    const html = readFileSync(join(REPO, 'play', f), 'utf8');
    const o = order(html, 'storagealias.js');
    assert.ok(o.alias >= 0 && o.alias === o.first, `play/${f}: storagealias.js is its first script`);
  }
  const docker = readFileSync(join(REPO, 'Dockerfile'), 'utf8');
  srcMatch(docker, /^COPY play\/index\.html .*play\/storagealias\.js .*\/srv\/$/m, 'the engine image serves it');
});

test('the gateway pages load the alias first', () => {
  for (const f of ['index.html', 'play.html']) {
    const html = readFileSync(join(SERVER, 'web', f), 'utf8');
    const o = order(html, '/admin/static/storagealias.js');
    assert.ok(o.alias >= 0 && o.alias === o.first, `server/web/${f}: storagealias.js is its first script`);
  }
});

// Every storage key literal the pages use is the new spelling, and the alias knows its old one.
const OLD_KEY = /['"`](omwmp[:_][A-Za-z]|omw[._][A-Za-z]|omw-(mp-session|mem-retries|net-retry|layer-redirects|sso-rescues|badcontent|mp-tour|mp-intro))/;
const NEW_KEY = /['"`](opentes3[:_.-][A-Za-z][A-Za-z0-9_.:-]*)['"`]/g;

function pageSources(): [string, string][] {
  const out: [string, string][] = [];
  for (const f of ['app.js', 'play.js']) out.push([`server/web/${f}`, readFileSync(join(SERVER, 'web', f), 'utf8')]);
  if (!noPlay) for (const f of ['index.html', 'launcher.html', 'mods.html', 'spsaves.js', 'spmods.js']) out.push([`play/${f}`, readFileSync(join(REPO, 'play', f), 'utf8')]);
  return out;
}

test('no page code names a storage key by its old spelling, and every new key has an alias', () => {
  const { alias } = page();
  let seen = 0;
  for (const [name, text] of pageSources()) {
    for (const line of text.split('\n')) {
      if (!/Storage|getItem|setItem|removeItem|lsGet|lsSet|KEY|tourKey|\bbase = /.test(line)) continue;
      const m = OLD_KEY.exec(line.replace(/'omw_set_clipboard'/g, ''));
      assert.equal(m, null, `${name}: an old storage key in: ${line.trim().slice(0, 160)}`);
      for (const k of line.matchAll(NEW_KEY)) {
        seen++;
        assert.ok(alias.pair(k[1]!), `${name}: ${k[1]} has no old spelling, a returning browser would lose it`);
      }
    }
  }
  // The gateway pages (server/web) alone name 17 keys; with play/ there are over 20. The peer
  // image's test stage has server/ only, so the floor follows what this copy holds.
  const floor = noPlay ? 12 : 20;
  assert.ok(seen > floor, `${seen} storage keys checked (expected more than ${floor})`);
});
