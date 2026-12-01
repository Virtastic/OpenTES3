// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-293 deploy gates: ci/jenkins/sp-gate.sh (run by host-gate.sh and deploy-test.sh) and the
// single-player probe in deploy/mp-health.py, against a local site built from the server's own
// client routes, healthy and broken in each way a gate must catch. Plus the deploy scripts'
// wiring: where the gates sit, and that rollback is untouched.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type Server } from 'node:http';
import { chooserRoute, clientRoutes } from '../src/net/client-routes';

const repo = join(import.meta.dirname, '..', '..');
const SP_GATE = join(repo, 'ci', 'jenkins', 'sp-gate.sh');
const HEALTH = join(repo, 'deploy', 'mp-health.py');
const have = (bin: string) => spawnSync('sh', ['-c', `command -v ${bin}`]).status === 0;
const skip = !existsSync(SP_GATE) ? 'ci/ is not in this image' : !have('bash') || !have('curl') ? 'needs bash and curl' : false;

const HASH = 'abc123def456';
const DEMO = '0fedcba98765';
const CHOOSER = '<!doctype html><main id="chooser"><li id="li-sp"><button id="card-sp">Morrowind</button></li>'
  + '<button id="card-online">Morrowind Online</button></main>';
const SIGNIN = '<!doctype html><div id="options">Sign in</div>';

interface Opts { noDemo?: boolean; noDemoVer?: boolean; immutableScripts?: boolean; gateway?: 'up' | 'down' | 'sp-off'; wasmType?: string; mwdata?: boolean; noBr?: boolean; root?: string; nomwRedirect?: boolean }

function site(o: Opts): string {
  const dir = join(tmpDir('sp-gate-'), 'play');
  mkdirSync(join(dir, 'e', HASH), { recursive: true });
  writeFileSync(join(dir, 'index.html'), `<!doctype html><script>var __ENGINE_VER = "${HASH}";${o.noDemoVer ? '' : ` var __DEMO_VER = "${DEMO}";`}</script>game`);
  writeFileSync(join(dir, 'launcher.html'), o.root ?? CHOOSER);
  for (const f of ['streamfs.js', 'storagealias.js', 'l10n.js', 'waitoverlay.js', 'spsaves.js', 'spmods.js', 'modlib.mjs']) writeFileSync(join(dir, f), `// ${f}`);
  writeFileSync(join(dir, 'mods.html'), '<!doctype html>mods');
  for (const f of ['openmw.js', 'openmw.wasm', 'openmw.data']) {
    writeFileSync(join(dir, 'e', HASH, f), `raw ${f}`);
    if (!o.noBr) writeFileSync(join(dir, 'e', HASH, `${f}.br`), `br ${f}`);
  }
  // OT3-1072: the free demo's own package, at demo/<hash>/.
  if (!o.noDemo) {
    mkdirSync(join(dir, 'demo', DEMO), { recursive: true });
    for (const f of ['openmw-demo.js', 'openmw-demo.data']) {
      writeFileSync(join(dir, 'demo', DEMO, f), `raw ${f}`);
      if (!o.noBr) writeFileSync(join(dir, 'demo', DEMO, `${f}.br`), `br ${f}`);
    }
  }
  return dir;
}

async function serve(o: Opts): Promise<{ base: string; stop(): Promise<void> }> {
  const dir = site(o);
  const chooser = chooserRoute({ clientDir: dir });
  const client = clientRoutes({ clientDir: dir });
  const srv: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://x');
      if (url.pathname === '/worlds') {
        if (o.gateway === 'down') { res.writeHead(502); res.end(); return; }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ worlds: [], maintenance: false, singlePlayer: o.gateway !== 'sp-off' }));
        return;
      }
      if (url.pathname.startsWith('/mwdata')) {
        if (o.mwdata) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); } else { res.writeHead(404); res.end(); }
        return;
      }
      if (o.nomwRedirect && url.pathname === '/index.html' && url.search === '?nomw') { res.writeHead(302, { location: '/play' }); res.end(); return; }
      if (o.wasmType && url.pathname.endsWith('.wasm')) {
        const orig = res.writeHead.bind(res);
        res.writeHead = ((code: number, h?: Record<string, string>) => orig(code, { ...h, 'content-type': o.wasmType! })) as typeof res.writeHead;
      }
      if (o.immutableScripts && /^\/[^/]+\.m?js$/.test(url.pathname)) {
        const orig = res.writeHead.bind(res);
        res.writeHead = ((code: number, h?: Record<string, string>) => orig(code, { ...h, 'cache-control': 'public, max-age=31536000, immutable' })) as typeof res.writeHead;
      }
      if (await chooser(req, res, url)) return;
      if (await client(req, res, url)) return;
      res.writeHead(404); res.end();
    })();
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const port = (srv.address() as { port: number }).port;
  return { base: `http://127.0.0.1:${port}`, stop: () => new Promise<void>((r) => { srv.closeAllConnections(); srv.close(() => r()); rmSync(dir, { recursive: true, force: true }); }) };
}

function run(cmd: string, args: string[], env: Record<string, string> = {}): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { env: { ...process.env, ...env }, timeout: 60_000 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: stdout + stderr });
    });
  });
}

const cases: [string, Opts, Record<string, string>, 0 | 1, RegExp][] = [
  ['a healthy site passes', { gateway: 'up' }, {}, 0, /ok   \/ offers Morrowind[\s\S]*application\/wasm[\s\S]*single-player gate passed/],
  ['the gateway down still passes, and SP_GATEWAY=down proves it', { gateway: 'down' }, { SP_GATEWAY: 'down' }, 0, /gateway is not answering \(\/worlds 502\)/],
  ['SP_GATEWAY=down fails while a gateway answers', { gateway: 'up' }, { SP_GATEWAY: 'down' }, 1, /FAIL gateway down/],
  ['singlePlayer=false with a sign-in "/" passes', { gateway: 'sp-off', root: SIGNIN }, {}, 0, /sign-in page \(single player off\)/],
  ['singlePlayer=false with the static chooser passes (Online offered)', { gateway: 'sp-off' }, {}, 0, /single player is off/],
  ['a chooser without the Morrowind card fails', { gateway: 'up', root: CHOOSER.replace(/<li id="li-sp">.*?<\/li>/, '') }, {}, 1, /FAIL \/ offers Morrowind/],
  ['a sign-in page at "/" with single player on fails', { gateway: 'up', root: SIGNIN }, {}, 1, /FAIL \/ is the chooser/],
  ['wasm with the wrong content-type fails', { gateway: 'up', wasmType: 'application/octet-stream' }, {}, 1, /FAIL e\/abc123def456\/openmw\.wasm/],
  ['retail data served anonymously fails', { gateway: 'up', mwdata: true }, {}, 1, /FAIL \/mwdata-manifest\.json/],
  ['no brotli siblings fail where brotli is required', { gateway: 'up', noBr: true }, {}, 1, /FAIL e\/abc123def456\/openmw\.js brotli/],
  ['...and pass where it is not', { gateway: 'up', noBr: true }, { SP_REQUIRE_BR: '0' }, 0, /single-player gate passed/],
  ['a year-long cache on a root page script fails', { gateway: 'up', immutableScripts: true }, {}, 1, /FAIL spsaves\.js Cache-Control/],
  ['?nomw redirected to sign-in fails', { gateway: 'up', nomwRedirect: true }, {}, 1, /FAIL \/index\.html\?nomw/],
  // OT3-1072: openmw.data no longer carries the demo, so its own package is part of the gate.
  ['the demo package is checked where the page names it', { gateway: 'up' }, {}, 0, /ok   demo\/0fedcba98765\/openmw-demo\.js 200[\s\S]*ok   demo\/0fedcba98765\/openmw-demo\.data brotli \(application\/octet-stream\)[\s\S]*single-player gate passed/],
  ['a missing demo package fails', { gateway: 'up', noDemo: true }, {}, 1, /FAIL demo\/0fedcba98765\/openmw-demo\.js -> status 404/],
  ['a page that names no demo package fails', { gateway: 'up', noDemoVer: true }, {}, 1, /FAIL demo version/],
];
for (const [label, o, env, want, re] of cases) {
  test(`sp-gate.sh: ${label}`, { skip }, async () => {
    const s = await serve(o);
    try {
      const r = await run('bash', [SP_GATE, s.base], env);
      assert.equal(r.code, want, r.out);
      assert.match(r.out, re, r.out);
    } finally { await s.stop(); }
  });
}

const pySkip = !existsSync(HEALTH) ? 'deploy/ is not in this image' : !have('python3') ? 'needs python3' : false;
test('mp-health.py --probe reports single player and multiplayer separately', { skip: pySkip }, async () => {
  const down = await serve({ gateway: 'down' });
  try {
    const r = await run('python3', ['-I', HEALTH, '--probe', down.base, '--data', tmpDir('nologs-')]);
    assert.match(r.out, /multiplayer DOWN, single player UP/, r.out);
    assert.match(r.out, /\/worlds answered 502/);
    assert.equal(r.code, 1, 'something is down');
  } finally { await down.stop(); }
  const up = await serve({ gateway: 'up' });
  try {
    const r = await run('python3', ['-I', HEALTH, '--probe', up.base, '--data', tmpDir('nologs-')]);
    assert.match(r.out, /multiplayer UP, single player UP/, r.out);
    assert.equal(r.code, 0);
  } finally { await up.stop(); }
  const broken = await serve({ gateway: 'up', mwdata: true, wasmType: 'text/plain' });
  try {
    const r = await run('python3', ['-I', HEALTH, '--probe', broken.base, '--data', tmpDir('nologs-')]);
    assert.match(r.out, /multiplayer UP, single player DOWN/, r.out);
    assert.match(r.out, /openmw\.wasm content-type/);
    assert.match(r.out, /served to an anonymous visitor/);
  } finally { await broken.stop(); }
});

const deployTest = join(repo, 'ci', 'jenkins', 'deploy-test.sh');
const hostGate = join(repo, 'ci', 'jenkins', 'host-gate.sh');
test('deploy scripts: syntax, where the single-player gates sit, rollback unchanged', { skip: !existsSync(deployTest) && 'ci/ is not in this image' }, () => {
  for (const f of [deployTest, hostGate, SP_GATE, join(repo, 'ci', 'jenkins', 'smoke-test.sh')]) {
    assert.equal(spawnSync('bash', ['-n', f]).status, 0, `bash -n ${f}`);
  }
  const d = readFileSync(deployTest, 'utf8');
  // Pre-swap: inside gate_candidate (engine), behind the live gateway and then with none.
  const gc = d.slice(d.indexOf('gate_candidate() {'), d.indexOf('drop_candidate() {'));
  assert.match(gc, /sp_gate "http:\/\/localhost:\$\{port\}" \|\| failed=1\n\s*gate_nogw \|\| failed=1/);
  assert.match(d, /MP_UPSTREAM=127\.0\.0\.1:9/, 'the no-gateway copy proxies to a closed port');
  assert.match(d, /SP_GATEWAY=down SP_EXPECT=on/);
  // Post-swap: a failure is a rollback like the others, and comes before the host gate.
  const post = d.indexOf('rollback "the single-player gate failed');
  assert.ok(post > d.indexOf('echo "==> swapping $NAME to $TAG"') && post < d.indexOf('host-gate.sh" "$PUBLIC_HOST"'));
  // Rollback semantics, verbatim: exit 1 = previous image back, exit 3 = site down.
  const rb = d.slice(d.indexOf('rollback() {'), d.indexOf('echo "==> swapping'));
  assert.match(rb, /start_container "\$NAME" "\$PREV_TAG" "\$RUN_ARGS"/);
  assert.match(rb, /ROLLBACK: OK\. \$NAME is back on \$PREV_TAG and healthy; \$TAG was NOT deployed\."\n\s*exit 1/);
  assert.match(rb, /THE SITE IS DOWN\."\n[^\n]*\n\s*exit 3/);
  assert.match(d, /docker rm -f \$NOGW/, 'drop_candidate also removes the no-gateway copy');
  // The optional browser gate is off unless asked for, and runs before anything ships.
  assert.ok(d.indexOf('SP_BROWSER_GATE:-0') < d.indexOf('docker save "$TAG"'));
  const h = readFileSync(hostGate, 'utf8');
  assert.match(h, /bash "\$\(dirname "\$0"\)\/sp-gate\.sh" "https:\/\/\$HOST" \|\| FAILED=/);
  assert.match(h, /https:\/\/\$HOST\/play/);
});
