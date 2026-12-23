// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2116: the page clears its address at every online start, not only at the first one, and a reload still comes back to
// the same world and character. The page's own start and reload run here, one after another.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PAGE = join(process.cwd(), '..', 'play', 'index.html');
const skip = existsSync(PAGE) ? false : 'play/ is not in this build context';

function tab() {
  const html = readFileSync(PAGE, 'utf8');
  const cut = (a: string, b: string): string => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i > 0 && j > i, `${a} is in the page`); return html.slice(i, j); };
  const at = html.indexOf("sessionStorage.getItem('opentes3:bootfrag')");
  const restore = html.slice(Math.max(html.indexOf('/*KEEPWORLD*/'), html.lastIndexOf(' try {\n', at)), html.indexOf('} catch (e) {}\n if (location.pathname', at)) + '} catch (e) {}';
  const read = `try { ${cut("var h = location.hash || '';\n               var tk", "} catch(e){ append('[mp sso err] '")}} catch (e) { throw e; }`;
  const store = new Map<string, string>(), location = { pathname: '/index.html', search: '', hash: '' };
  const history = { replaceState(_s: null, _t: string, u: string) { const m = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(u)!; location.search = m[2] ?? ''; location.hash = m[3] ?? ''; } };
  const sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
  /** One start of the page at the address as it is now: what the page knows, and what the address says afterwards. */
  const start = (): Record<string, any> => {
    const ENV: Record<string, string> = {}, window: Record<string, any> = {};
    vm.runInNewContext(`${restore}\n${read}`, { location, history, sessionStorage, localStorage: sessionStorage, ENV, window, append() {}, decodeURIComponent, fetch: () => new Promise(() => {}) });
    return { token: window.__omwLockerToken, frag: window.__omwBootFrag, character: ENV.OPENMW_MP_CHARACTER, ticket: ENV.OPENMW_MP_TICKET, address: location.search + location.hash };
  };
  return { location, store, start };
}
const FRAG = 'mwdata=1&mphome=w&mp=w&mplocker=T1&mpaccount=a1&mpchar=c1&mpcharname=Ann';

test('the address is clear after a start, a reload and a second one, and each still knows its player', { skip }, () => {
  const t = tab();
  t.location.hash = `#${FRAG}&mpticket=ONCE`; // from the launcher
  const first = t.start();
  assert.deepEqual([first.token, first.character, first.ticket, first.address], ['T1', 'c1', 'ONCE', '']);
  for (const n of ['a reload', 'a second reload']) {
    const s = t.start();
    assert.deepEqual([s.token, s.character, s.ticket, s.address], ['T1', 'c1', undefined, ''], n);
    assert.equal(s.frag, FRAG, 'and what the page rebuilds an address from is whole');
  }
});

test('it is clear after the restart that follows the check of a new player\'s files', { skip }, () => {
  const t = tab();
  t.location.hash = '#mphome=w&mp=w&mpaccount=a1&mpchar=c9&mpnew=1&mplocker=T1&mwdata=1'; // the gate's own address: no ticket
  const s = t.start();
  assert.deepEqual([s.token, s.character, s.address], ['T1', 'c9', '']);
  assert.match(t.store.get('opentes3:bootfrag')!, /mpnew=1/, 'a reload goes on with the same creation');
  assert.deepEqual([t.start().character, t.location.hash], ['c9', '']);
});

test('an address that carries nothing of the player is left as it is', { skip }, () => {
  const t = tab();
  t.location.hash = '#mp=w&mpchar=c1';
  assert.equal(t.start().address, '#mp=w&mpchar=c1');
});
