// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2317 (finding 1212): Chrome and Edge know why a page died ("oom", "unresponsive", a crash) and post it to the address
// the page names in a Reporting-Endpoints header. The game page named none. /clientlog takes those reports, logs
// the reason, the visibility and the browser, and never the page's address or the browser's whole name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { clientLogRoute } from '../src/net/http';
import { metrics, renderMetrics } from '../src/metrics';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';
// As Chromium 159 sends it (recorded from a page whose process was crashed).
const crash = (body: object, ua = UA) => ({ age: 66000, body: { crash_report_api: {}, is_top_level: true, visibility_state: 'visible', ...body }, type: 'crash', url: 'https://play.example/index.html?secret=1', user_agent: ua });

async function post(t: { after: (f: () => void) => void }, body: unknown, type = 'application/reports+json') {
  const said: string[] = [], out = process.stdout.write.bind(process.stdout), err = process.stderr.write.bind(process.stderr);
  const srv = createServer((q, r) => { if (!clientLogRoute(q, r, '/clientlog')) { r.writeHead(404); r.end(); } });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.close(); });
  const take = (real: typeof out) => ((s: string | Uint8Array, ...a: unknown[]) => { said.push(String(s)); return (real as (...x: unknown[]) => boolean)(s, ...a); }) as typeof process.stdout.write;
  process.stdout.write = take(out); process.stderr.write = take(err);
  try {
    const r = await fetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/clientlog`, { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) });
    return { status: r.status, lines: said.join('').split('\n').filter((l) => l.includes('[crash]')) };
  } finally { process.stdout.write = out; process.stderr.write = err; }
}

test('1212: the browser says why a page died, and one line says so here', async (t) => {
  metrics.clientCrashReports.reset();
  const r = await post(t, [crash({ reason: 'oom' }), crash({ reason: 'unresponsive', visibility_state: 'hidden' }, UA.replace('Safari/537.36', 'Safari/537.36 Edg/159.0.0.0')), crash({}), crash({ reason: '<b>x' }),
    { type: 'deprecation', age: 1, url: 'https://play.example/', body: { id: 'x', message: 'old' } }]);
  assert.equal(r.status, 204);
  const texts = r.lines.map((l) => /\[crash\] [^"]*/.exec(l)![0]);
  assert.deepEqual(texts, ['[crash] reason=oom hidden=0 ago=66s browser=Chrome/159', '[crash] reason=unresponsive hidden=1 ago=66s browser=Edg/159',
    '[crash] reason=crash hidden=0 ago=66s browser=Chrome/159', '[crash] reason=crash hidden=0 ago=66s browser=Chrome/159']);
  assert.doesNotMatch(r.lines.join(), /secret|play\.example|Windows/);
  const m = renderMetrics();
  assert.ok(m.includes('client_crash_reports_total{hidden="0",reason="oom"} 1'));
  assert.ok(m.includes('client_crash_reports_total{hidden="0",reason="crash"} 2'));
});

test('1212: junk in a report is dropped, and a list is a report only when it says so', async (t) => {
  assert.deepEqual((await post(t, [null, 7, 'x', {}, { type: 'crash' }])).lines.map((l) => /\[crash\] [^"]*/.exec(l)![0]), ['[crash] reason=crash hidden=0 ago=-s browser=-']);
  assert.equal((await post(t, [crash({})], 'application/json')).status, 400);
  assert.equal((await post(t, { lines: ['x'] })).status, 400);
});

const caddy = new URL('../../deploy/Caddyfile', import.meta.url);
test('1212: every page names /clientlog for the browser\'s reports', { skip: !existsSync(caddy) && 'deploy/ is not in this image' }, () => {
  assert.match(readFileSync(caddy, 'utf8'), /^\theader @html Reporting-Endpoints `default="\/clientlog"`$/m);
});
