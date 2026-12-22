// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-861 / OT3-863: scenarios that SIGKILL the server's own sim peer again and again while a human
// stays in. The player is in flight at the first kill and at every kill that lands after a
// restarted peer's hello, so with the OT3-278 peer crash quarantine on, two such kills KICK the
// player (s865 in the 58414dd9 sweep: peer.crash_implicated strikes 2 -> peer.quarantine ->
// conn.disconnect KICKED). Their kills are scripted, not input-caused, so each turns the quarantine
// off. Since OT3-862 a SIGKILL strikes nobody anyway; the rules stay off as belt and braces. This
// proves their serverRules really do that through the server's own config loader (a misspelt key
// or section would be a silent no-op), and that the quarantine itself no longer kicks
// the player on the second scripted kill (OT3-862), while two fault exits still do.
//   s865 (OT3-861): the south region's peer is killed while A, alone in that region, stays in.
//   s311 (OT3-863): the peer is kept dead (re-killed every 2 s as it respawns) while A stays in.
// Audited and left on (OT3-863): s119 kills the peer once (one strike); s69 kills a hand-spawned
// peer (no supervisor, no onCrash); s92/s426/s178/s845 kill the whole server (strikes are in memory
// and a new server starts clean); s41/s42/s216 kill a browser or the soak bots, not a peer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig, type Config } from '../src/config';
import { PeerQuarantine, inbound } from '../src/core/peerquarantine';
import type { Peer } from '../src/core/players';

const DIR = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios');
const SCENARIOS: { file: string; also?: (cfg: Config) => void }[] = [
  { file: 's865-region-peer-dies-alone.mjs', also: (cfg) => assert.equal(cfg.simPeer.regionOutageAction, 'keep') },
  { file: 's311-peer-dead-recovering.mjs', also: (cfg) => assert.equal(cfg.simPeer.outageGraceSec, 1800) },
];

for (const { file, also } of SCENARIOS) {
  const path = join(DIR, file);
  const opts = existsSync(path) ? {} : { skip: 'wasm-build/ is not part of the server image' };
  test(`${file} serverRules load with the peer crash quarantine off`, opts, async () => {
    const { serverRules } = await import(pathToFileURL(path).href) as { serverRules: string };
    const dir = mkdtempSync(join(tmpdir(), 'peerkill-rules-'));
    try {
      writeFileSync(join(dir, 'config.toml'), `${serverRules}\n[server]\npassword = "x"\n`);
      const cfg = loadConfig(dir);
      assert.equal(cfg.limits.peerCrashQuarantine, false);
      also?.(cfg);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('with the quarantine on, the lone player in flight at two scripted peer kills stays in (OT3-862); two faults still kick', () => {
  const kicked = (enabled: boolean, signal: string): string[] => {
    let t = 1_000_000;
    const q = new PeerQuarantine({ enabled, ringSize: 64, inflightMs: 10_000, windowMs: 30 * 60_000, strikes: 2, now: () => t });
    const peer = q.wrap('south', { sendEvent: () => {}, sendBinary: () => true, sendBinaryFrame: () => true } as unknown as Peer);
    const out: string[] = [];
    for (let crash = 0; crash < 2; crash++) {
      // A's routine binary frames (bin:258 in the s865 sweep's evidence) reach the peer, then the kill.
      inbound.current = { id: 2, account: 'bot-a', name: 'bot-a', label: 'bin:258' };
      try { peer.sendBinary(258, Buffer.alloc(4)); } finally { inbound.current = undefined; }
      t += 170;
      out.push(...q.onCrash('south', { code: -1, signal }).quarantine.map((x) => x.account));
      t += 18_000;
    }
    return out;
  };
  assert.deepEqual(kicked(true, 'SIGKILL'), [], 'OT3-862: a scripted SIGKILL (as s865/s311 send) is not an input\'s fault');
  assert.deepEqual(kicked(true, 'SIGSEGV'), ['bot-a'], 'OT3-278 still kicks a lone sender in flight at two faults');
  assert.deepEqual(kicked(false, 'SIGSEGV'), [], 'off: A stays in');
});
