// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1492: a tab open across a deploy resumed into the new server on its old engine (prod
// 2026-12-03 engine.hash_mismatch right after the restart). On a rejoin after a drop the page
// reads the engine the site serves and reloads once per new version.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

function block(): string {
  const all = [...html.matchAll(/OT3-1492 ENGINE WATCH: BEGIN([\s\S]*?)OT3-1492 ENGINE WATCH: END/g)];
  assert.equal(all.length, 1, 'exactly one engine-watch block');
  return all[0]![1]!;
}

test('engine watch: a new served engine reloads once, the same one never', opts, () => {
  const decide = new Function(`${block()}\n; return omwEngineWatchDecide;`)() as
    (running: string, served: string, reloadedFor: string | null) => string | null;
  const page = (v: string) => `<script>\n var __ENGINE_VER = "${v}";\n</script>`;
  assert.equal(decide('f95c157ac270', page('aff207e17a53'), null), 'aff207e17a53', 'a deploy moved the engine: reload');
  assert.equal(decide('aff207e17a53', page('aff207e17a53'), null), null, 'same engine: stay');
  assert.equal(decide('f95c157ac270', page('aff207e17a53'), 'aff207e17a53'), null, 'already reloaded for it: no loop');
  assert.equal(decide('__ENGINE_VERSION__', page('aff207e17a53'), null), null, 'an unstamped dev build never reloads');
  assert.equal(decide('f95c157ac270', '', null), null, 'no answer (server down) is not a new engine');
  assert.equal(decide('f95c157ac270', page('__ENGINE_VERSION__'), null), null);
});

test('engine watch: the served page still carries the stamp it reads, and a rejoin triggers it', opts, () => {
  assert.match(html, /var __ENGINE_VER = "__ENGINE_VERSION__";/, 'the regex reads the line the build stamps');
  assert.match(html, /if \(wasJoined && dropped\) omwEngineWatch\(\)/, 'a rejoin after a drop checks the engine');
});
