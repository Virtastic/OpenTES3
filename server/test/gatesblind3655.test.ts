// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3655: the public gates of a deploy must not say ok without having seen this build. host-gate.sh and sp-gate.sh against a
// made-up curl that answers like the live site, with one answer wrong at a time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const repo = join(import.meta.dirname, '..', '..');
const HOST_GATE = join(repo, 'ci', 'jenkins', 'host-gate.sh'), SP_GATE = join(repo, 'ci', 'jenkins', 'sp-gate.sh'), DEPLOY = join(repo, 'deploy', 'deploy-compose.sh');
const skip = !existsSync(HOST_GATE) ? 'ci/ is not in this image' : spawnSync('sh', ['-c', 'command -v bash && command -v python3']).status !== 0 || !existsSync(DEPLOY) ? 'needs bash, python3 and deploy/' : false;
const NEW = 'aaaaaaaaaaaa', OLD = 'bbbbbbbbbbbb';
// Like January's page: its own script holds the stamped line as a pattern, above the line itself (OT3-3671).
const page = (v: string) => String.raw`<!doctype html><script>var m = /var __ENGINE_VER = "([0-9a-f]{12})"/.exec(t);` + `\nvar __ENGINE_VER = "${v}";</script>\n`;

const CURL = `#!/usr/bin/env bash
url="\${@: -1}" args=" $* "
case "$url" in
  */index.html*) case "$args" in *" -D- "*) printf 'HTTP/2 200\\r\\nCross-Origin-Opener-Policy: same-origin\\r\\nCross-Origin-Embedder-Policy: require-corp\\r\\n' ;; *" -I "*) ;; *) case "$url" in *\?gate=*) cat "$F_PAGE" ;; *) cat "\${F_EDGE:-$F_PAGE}" ;; esac ;; esac ;;
  */play) echo '<div id="options">' ;;
  */auth/providers) printf '%s' "$F_PROVIDERS" ;;
  */start) printf '%s' "$F_RETURN" ;;
  */worlds) printf '%s\\n%s' "$F_WORLDS" "\${F_WORLDS:+200}" ;;
  */mwdata*) if [ -n "$F_LOST" ] && [ ! -e "$F_PAGE.lost" ]; then : > "$F_PAGE.lost"; printf 000; else printf '%s' "$F_RETAIL"; fi ;;
  https://play.example.org/) printf 200 ;;
esac
`;
function gate(script: string, arg: string, env: Record<string, string>) {
  const dir = tmpDir('gates3655-'), curl = join(dir, 'curl'), file = join(dir, 'page.html');
  writeFileSync(curl, CURL); chmodSync(curl, 0o755); writeFileSync(file, page(env.PAGE_ENGINE ?? NEW));
  const r = spawnSync('bash', [script, arg], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, CURL: curl, F_PAGE: file, SP_GATE: '0', EXPECT_ENGINE: NEW, EXPECT_WAIT: '0', SP_RETRY_WAIT: '0', F_LOST: '', EXPECT_PAGE: '',
    F_PROVIDERS: '{"providers":["google","discord"]}', F_RETURN: 'https://play.example.org/#mperror=unknown_provider', F_WORLDS: '{"worlds":[{"id":"vvardenfell","up":true}]}', F_RETAIL: '404', ...env } });
  return { code: r.status, out: r.stdout + r.stderr };
}
const host = (env: Record<string, string> = {}) => gate(HOST_GATE, 'play.example.org', env);

test('OT3-3655: host-gate.sh passes on the page of the build just deployed, and says which one', { skip }, () => {
  const r = host({ EXPECT_PAGE: createHash('sha256').update(page(NEW)).digest('hex') });
  assert.equal(r.code, 0, r.out);
  srcMatch(r.out, /ok {3}players get the page of build aaaaaaaaaaaa\n[\s\S]*byte for byte\n[\s\S]*offers a sign-in[\s\S]*single player was NOT looked at[\s\S]*host gate passed/);
});
test('OT3-3655: host-gate.sh fails on the page of the version from before, on no page, on no sign-in and on no way back from it', { skip }, () => {
  for (const [env, says] of [
    [{ PAGE_ENGINE: OLD }, /FAIL the public page -> it names engine 'bbbbbbbbbbbb', not aaaaaaaaaaaa/],
    [{ F_PAGE: '/dev/null' }, /FAIL the public page -> it names engine 'none'/],
    [{ F_PROVIDERS: '{ "providers": [] }' }, /FAIL \/auth\/providers -> the list is empty/],
    [{ F_PROVIDERS: '' }, /FAIL \/auth\/providers -> got: \n/],
    [{ F_RETURN: '' }, /FAIL sign-in return URL -> no answer/],
  ] as const) {
    const r = host(env); assert.equal(r.code, 1, r.out); srcMatch(r.out, says); srcMatch(r.out, /1 check\(s\) failed/); srcNoMatch(r.out, /host gate passed/);
  }
});
test('OT3-3655: what is not a reason to go back is said all the same: no build to expect, an old copy at the CDN, another page of the same engine', { skip }, () => {
  let r = host({ EXPECT_ENGINE: '', PAGE_ENGINE: OLD }); assert.equal(r.code, 0, r.out); srcMatch(r.out, /WARN the build the public page names was NOT compared/);
  const old = join(tmpDir('edge3655-'), 'old.html'); writeFileSync(old, page(OLD));
  r = host({ F_EDGE: old }); assert.equal(r.code, 0, 'a purge mends this, going back does not'); srcMatch(r.out, /WARN PLAYERS STILL GET THE OLD PAGE \(engine 'bbbbbbbbbbbb'\) from the CDN: purge/);
  r = host({ EXPECT_PAGE: '0'.repeat(64) }); assert.equal(r.code, 0, r.out); srcMatch(r.out, /WARN index\.html is not byte for byte/);
});
test('OT3-3655: sp-gate.sh: only a refusal counts as one: no answer and a 5xx beside a running gateway do not', { skip }, () => {
  const up = '{"worlds":[]}';
  for (const [code, worlds, says] of [['404', up, 'ok   P refused to an anonymous visitor'], ['403', '', 'ok   P refused'], ['502', '', 'ok   P not served: the gateway is away'],
    ['000', up, 'FAIL P -> got 000'], ['502', up, 'FAIL P -> got 502'], ['302', up, 'FAIL P -> got 302'], ['200', up, 'FAIL P -> served to an anonymous visitor']] as const) {
    const r = gate(SP_GATE, 'https://play.example.org', { F_RETAIL: code, F_WORLDS: worlds });   // the rest of the site is missing: only these lines are looked at
    for (const p of ['/mwdata-manifest.json', '/mwdata/Morrowind.esm']) assert.ok(r.out.includes(says.replace('P', p)), `${code} ${worlds}: ${r.out.slice(-600)}`);
  }
});
test('OT3-3655: sp-gate.sh: one lost answer about the retail files is asked again, and the second one counts', { skip }, () => {
  let r = gate(SP_GATE, 'https://play.example.org', { F_LOST: '1' }); srcMatch(r.out, /ok {3}\/mwdata-manifest\.json refused to an anonymous visitor \(404\)/); srcNoMatch(r.out, /got 000/);
  r = gate(SP_GATE, 'https://play.example.org', { F_LOST: '1', F_RETAIL: '200' }); srcMatch(r.out, /FAIL \/mwdata-manifest\.json -> served to an anonymous visitor/);
});
test('OT3-3655: the deploy tells the gate which build and page to expect', { skip: !existsSync(DEPLOY) && 'deploy/ is not in this image' }, () => {
  const s = readFileSync(DEPLOY, 'utf8'), at = s.indexOf('export EXPECT_ENGINE="$SERVED_ENGINE"');
  assert.ok(at > 0 && at < s.indexOf('run bash "$REPO/ci/jenkins/host-gate.sh"'));
  srcMatch(s, /EXPECT_PAGE="\$\(docker run --rm --network none --entrypoint sha256sum "\$ENGINE_IMAGE" \/srv\/index\.html/);
});
