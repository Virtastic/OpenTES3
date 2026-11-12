// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: IS THIS WORLD SIMULATED, AND WHAT DO PLAYERS GET WHEN IT IS NOT.
//
// The maintainer's decision: refuse players when the sim peer is dead, and recover by itself.
// SimPeerSupervisor (simpeer.ts) does the recovering; this is the one place that turns "is a
// peer in the world right now" plus the supervisor's disabled state into what the rest of the
// server acts on: whether a new joiner is let in, whether players already inside are sent to
// the reconnect screen, whether the process should give up and be restarted, and what /status,
// the admin dashboard and the metrics say. Pure state + an injected clock, so tests drive it.
//
// Only a deployment that RUNS a peer is judged here. The peerless test host and the soak server
// (simPeer.enabled = false) are always 'off' = never refused, exactly as before.
import { log } from '../log';
import type { SimPeerDisabled } from './simpeer';

export type SimState = 'off' | 'up' | 'starting' | 'restarting' | 'recovering';

export interface SimHealthSettings {
  /** A peer is configured and expected (simPeer.enabled && game data ok). */
  expected: () => boolean;
  /** Unsimulated this long (and not disabled) = no longer "a restart": refuse new joiners. */
  refuseJoinsAfterMs: number;
  /** Unsimulated this long = players already inside are sent to the reconnect screen. 0 = never. */
  outageGraceMs: number;
  /** Unsimulated this long = the process asks to be restarted. 0 = never. */
  exitAfterMs: number;
  /** Minimum gap between two `sim.join_refused` log lines (the counter counts every one). */
  refusalLogEveryMs?: number;
  /** OT3-301: this instance judges ONE region of a [[simPeer.regions]] world, not the world.
   *  Logged on every line, and named in the refusal. Absent = the world-level instance. */
  region?: string;
  /** OT3-301: recovering this long = ONE `sim.outage_alert` line (and, once it is simulated
   *  again, one `sim.outage_recovered`). [notifications].events turns them into mail/webhooks.
   *  0 / absent = no alert lines. */
  alertAfterMs?: number;
  now?: () => number;
}

export class SimHealth {
  private readonly now: () => number;
  private readonly bootAt: number;
  private simulatedNow = false;
  private everSimulated = false;
  /** Start of the current outage (boot, until the first peer is seen). */
  private outageSince: number;
  private disabled?: Readonly<SimPeerDisabled>;
  private stateNow: SimState = 'off';
  private evictedThisOutage = false;
  private exitRequested = false;
  private lastRefusalLog = -Infinity;
  private refusalsSuppressed = 0;
  private recoveringSince?: number;
  private alerted = false;

  constructor(private readonly s: SimHealthSettings) {
    this.now = s.now ?? Date.now;
    this.bootAt = this.now();
    this.outageSince = this.bootAt;
  }

  /** Feed the live facts (server.ts, every authority pass and on every peer join/leave). */
  update(simulated: boolean, disabled: Readonly<SimPeerDisabled> | undefined): void {
    const now = this.now();
    if (simulated && !this.simulatedNow) {
      this.everSimulated = true;
      this.evictedThisOutage = false;
      this.exitRequested = false;
    }
    if (!simulated && this.simulatedNow) this.outageSince = now;
    this.simulatedNow = simulated;
    this.disabled = disabled;
    const next = this.computeState();
    if (next !== this.stateNow) {
      const prev = this.stateNow;
      this.stateNow = next;
      // ONE line per state change; refusals are logged separately and rate-limited.
      log(next === 'recovering' ? 'error' : next === 'up' || next === 'off' ? 'info' : 'warn', 'sim.state', {
        ...this.tag(), from: prev, to: next,
        ...(next === 'up' && prev !== 'off' ? { outageMs: now - this.outageSince } : {}),
        ...(next !== 'up' && next !== 'off' ? { unsimulatedMs: now - this.outageSince } : {}),
        ...(disabled ? { reason: disabled.reason, kind: disabled.kind } : {}),
      });
      if (next === 'recovering') this.recoveringSince = now;
      if (next === 'up' || next === 'off') {
        if (this.alerted) log('warn', 'sim.outage_recovered', { ...this.tag(), outageMs: now - this.outageSince });
        this.alerted = false;
        this.recoveringSince = undefined;
      }
    }
    // OT3-301: the off-box alert, once per outage (time alone crosses it: update runs every 2 s).
    const alertMs = this.s.alertAfterMs ?? 0;
    if (alertMs > 0 && !this.alerted && this.stateNow === 'recovering' && this.recoveringSince !== undefined
        && now - this.recoveringSince >= alertMs) {
      this.alerted = true;
      log('error', 'sim.outage_alert', {
        ...this.tag(), recoveringMs: now - this.recoveringSince, unsimulatedMs: now - this.outageSince,
        ...(disabled ? { reason: disabled.reason, kind: disabled.kind } : {}),
      });
    }
  }

  private computeState(): SimState {
    if (!this.s.expected()) return 'off';
    if (this.simulatedNow) return 'up';
    if (this.disabled) return 'recovering';
    const ms = this.now() - this.outageSince;
    if (ms >= this.s.refuseJoinsAfterMs) return 'recovering';
    return this.everSimulated ? 'restarting' : 'starting';
  }

  get state(): SimState { return this.stateNow; }

  /** starting / restarting / recovering: a peer is expected and nothing simulates this. */
  get inOutage(): boolean { return this.stateNow !== 'up' && this.stateNow !== 'off'; }

  private tag(): { region?: string } { return this.s.region !== undefined ? { region: this.s.region } : {}; }

  /** Milliseconds the current outage has lasted; 0 while simulated or not judged. */
  unsimulatedMs(): number {
    return this.stateNow === 'up' || this.stateNow === 'off' ? 0 : this.now() - this.outageSince;
  }

  /** The SHUTDOWN detail a new joiner is refused with, or undefined to admit them. */
  refusal(): string | undefined {
    this.update(this.simulatedNow, this.disabled); // time alone can cross refuseJoinsAfterMs
    if (this.stateNow !== 'recovering') return undefined;
    if (this.disabled?.kind === 'misconfig') {
      return 'the world’s simulation is down and the server operator has been alerted; you will be let in automatically once it is back';
    }
    if (this.s.region !== undefined) {
      return 'this part of the world is recovering — its simulation is restarting; you will be let in automatically';
    }
    return 'the world is recovering — its simulation is restarting; you will be let in automatically';
  }

  /** Count a refusal; logs the first and then at most one line per refusalLogEveryMs. */
  noteRefused(ip: string): void {
    const now = this.now();
    if (now - this.lastRefusalLog < (this.s.refusalLogEveryMs ?? 60_000)) { this.refusalsSuppressed++; return; }
    log('warn', 'sim.join_refused', {
      ...this.tag(), ip, state: this.stateNow, unsimulatedMs: this.unsimulatedMs(),
      ...(this.disabled ? { reason: this.disabled.reason } : {}),
      ...(this.refusalsSuppressed > 0 ? { suppressed: this.refusalsSuppressed } : {}),
    });
    this.lastRefusalLog = now;
    this.refusalsSuppressed = 0;
  }

  /** True ONCE per outage when connected players should go to the reconnect screen. */
  takeEviction(): boolean {
    if (this.evictedThisOutage || this.s.outageGraceMs <= 0 || !this.everSimulated) return false;
    if (this.stateNow === 'up' || this.stateNow === 'off') return false;
    if (this.now() - this.outageSince < this.s.outageGraceMs) return false;
    this.evictedThisOutage = true;
    return true;
  }

  /** True ONCE when the outage has outlasted exitAfterMs (counted from boot if never simulated). */
  takeExit(): boolean {
    if (this.exitRequested || this.s.exitAfterMs <= 0) return false;
    if (this.stateNow === 'up' || this.stateNow === 'off') return false;
    if (this.now() - this.outageSince < this.s.exitAfterMs) return false;
    this.exitRequested = true;
    return true;
  }

  /** For /status, the admin dashboard and the gateway's listing. */
  snapshot(): { state: SimState; unsimulatedSec: number; reason?: string; kind?: string; nextRetrySec?: number } {
    const d = this.disabled;
    return {
      state: this.stateNow,
      unsimulatedSec: Math.round(this.unsimulatedMs() / 1000),
      ...(d ? { reason: d.reason, kind: d.kind, nextRetrySec: Math.max(0, Math.round((d.retryAt - this.now()) / 1000)) } : {}),
    };
  }
}
