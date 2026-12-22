// OT3-1065 (hotfix 13 boot hang): s1602 is the single-client boot bisect. Its query comes from
// BISECT_QUERY or S1602_QUERY (the one run-harness.sh passes to the container), normalized to
// extra page params; its verdict line is what ~/opentes3-work/bin/boot-bisect.sh greps.
// Skips when the wasm-build tree is absent (the peer image's server/-only copy).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const F = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', 's1602-boot-bisect.mjs');

test('s1602 boot bisect: query normalization, timeout, verdict line', { skip: !existsSync(F) && 'wasm-build absent' }, async () => {
  const m = await import(pathToFileURL(F).href);
  assert.equal(m.JOIN_TIMEOUT_MS, 180_000);
  assert.equal(m.bisectQuery({}), '');
  assert.equal(m.bisectQuery({ BISECT_QUERY: '?vmdepth=0&wxlight=0' }), 'vmdepth=0&wxlight=0');
  assert.equal(m.bisectQuery({ S1602_QUERY: '&tier=low' }), 'tier=low');
  assert.equal(m.bisectQuery({ BISECT_QUERY: 'a=1', S1602_QUERY: 'b=2' }), 'a=1');
  assert.equal(m.extraParams(''), '');
  assert.equal(m.extraParams('tier=low'), '&tier=low');
  assert.equal(m.verdictLine('', 17_250, null), '[bisect] verdict query=(baseline) joined in 17.3 s');
  assert.equal(m.verdictLine('vmdepth=0', null, 'Loading Morrowind'), '[bisect] verdict query=vmdepth=0 hung (no Joined in 180 s; last screen: Loading Morrowind)');
});

test('s1602 shadowcast probe (OT3-1688 measure first): marker, line, installed before boot', { skip: !existsSync(F) && 'wasm-build absent' }, async () => {
  const m = await import(pathToFileURL(F).href);
  const frag = join(import.meta.dirname, '..', '..', 'openmw', 'files', 'shaders', 'compatibility', 'shadowcasting.frag');
  if (existsSync(frag)) assert.ok(readFileSync(frag, 'utf8').includes(m.SHADOWCAST_MARKER), 'marker is in shadowcasting.frag');
  assert.equal(m.SHADOWCAST_VARIANTS, 8);
  assert.ok(m.SHADOWCAST_PROBE.includes('WebGL2RenderingContext.prototype') && m.SHADOWCAST_PROBE.includes(m.SHADOWCAST_MARKER));
  assert.doesNotThrow(() => new Function(m.SHADOWCAST_PROBE));
  assert.equal(m.shadowcastLine({ links: 3, linkMs: 41.6, funcs: [516, 519, 516, null] }), '[bisect] shadowcast links=3 of 8 linkMs=42 alphaFuncs=516,519');
  assert.equal(m.shadowcastLine({ links: 0, linkMs: 0, funcs: [] }), '[bisect] shadowcast links=0 of 8 linkMs=0');
  assert.match(m.shadowcastLine(null), /^\[bisect\] shadowcast links=\? of 8/);
  assert.match(readFileSync(F, 'utf8'), /newDocScript: SHADOWCAST_PROBE/);
});
