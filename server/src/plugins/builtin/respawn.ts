// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Where a dead player comes back.
//
// Morrowind has no respawn — vanilla death is "reload your save" — so multiplayer has to invent
// one, and the invention is a gameplay decision rather than a technicality. Getting it wrong is
// the difference between dying being a setback and dying ending the session.
//
// THE ORDER MATTERS:
//
//   0'. [rules] downed = true (OT3-294): core/downed.ts decides who is downed (anyone a
//      player could plausibly reach), runs bleed-out and the hold revive, and calls
//      respawnDowned below for the ones that come back by respawn. Item 0 is the off mode.
//   0. DOWNED (OT3-174): with a party member online, nobody respawns at once. They lie where
//      they fell for DOWNED_MS while the party is told; a party member's Restore Health
//      (spell or scroll) stands them up in place. Unrevived, they respawn by the order below.
//   1. The last town with a temple or chapel this character visited (entered a building of):
//      outside the door they used. All items kept. Ahead of even the configured point.
//   1b. The operator's configured respawn point, if they set one.
//   1c. The nearest temple or shrine this character has visited (OT3-174), all items kept.
//   2. WHERE YOU DIED. Not ideal (it can loop in a bad spot) but it is recoverable, and it is
//      strictly better than the alternative below.
//
// What this replaced: an unconditional teleport to `[rules] respawnCellKey`, whose shipped
// default WAS the Example Suite demo's village spawn — a coordinate from a different game world
// entirely, so on retail Morrowind every death threw the player somewhere arbitrary. The
// shipped default is now "" (where you fell; backlog 355), and the demo coordinate lives in
// the browser harness config. An operator who sets a point set it on purpose: no warning.

import type { Plugin, PluginApi, PluginPlayer } from '../api';
import { msg } from '../../l10n';
import { serverLine } from '../../core/chat';

export const DOWNED_MS = 30_000;
const REVIVE_HP_FRACTION = 0.25;
// Per server (the api is one per server): who is downed, and their respawn timer.
const downedBy = new WeakMap<PluginApi, Map<number, ReturnType<typeof setTimeout>>>();
const downedOf = (api: PluginApi) => {
  let m = downedBy.get(api);
  if (!m) downedBy.set(api, (m = new Map()));
  return m;
};

const cooldownBy = new WeakMap<PluginApi, Map<number, ReturnType<typeof setTimeout>>>();
const cooldownOf = (api: PluginApi) => {
  let m = cooldownBy.get(api);
  if (!m) cooldownBy.set(api, (m = new Map()));
  return m;
};

function scheduleOrRun(api: PluginApi, player: PluginPlayer, run: () => void): void {
  const delaySec = api.config.rules.respawnDelaySec ?? 0;
  if (!(delaySec > 0)) { run(); return; }
  const cooldown = cooldownOf(api);
  if (cooldown.has(player.id)) return;
  const ms = Math.round(delaySec * 1000);
  const timer = setTimeout(() => { cooldown.delete(player.id); run(); }, ms);
  timer.unref?.();
  cooldown.set(player.id, timer);
  api.chat(player.id, serverLine(msg('srv.respawn.cooldown', { s: Math.max(1, Math.round(delaySec)) })));
  api.log('info', 'respawn.cooldown', { id: player.id, delaySec });
}

const EXTERIOR = /^-?\d+,-?\d+$/;

// OT3-175: the only cost of dying. A SECOND return to a shrine within REPEAT_MS comes back at
// half health, magicka and fatigue (and nothing is ever lost). Keyed by character name so a
// relog does not dodge it; a re-sent PlayerDeath (< RESEND_MS apart) is the same death.
export const REPEAT_MS = 5 * 60_000;
const RESEND_MS = 10_000;
const WEAKEN_FROM_LEVEL = 5;
const lastRespawnBy = new WeakMap<PluginApi, Map<string, number>>();

function weakened(api: PluginApi, player: PluginPlayer, now = Date.now()): boolean {
  let m = lastRespawnBy.get(api);
  if (!m) lastRespawnBy.set(api, (m = new Map()));
  const key = player.name.toLowerCase();
  const prev = m.get(key);
  if (prev !== undefined && now - prev < RESEND_MS) return false;
  m.set(key, now);
  if (prev === undefined || now - prev >= REPEAT_MS) return false;
  return (api.levelOfPlayer?.(player.id) ?? 1) >= WEAKEN_FROM_LEVEL;
}

/** OT3-174: the visited shrine nearest to where they fell (outdoors), or to the last outdoor
 *  spot they left (indoors). Shrines with no outdoor reference lose to any that have one;
 *  with no reference point at all, the most recently visited wins. */
export function nearestShrine(api: PluginApi, playerId: number, fell: { cellKey: string; x: number; y: number } | undefined) {
  const v = api.shrinesOf?.(playerId);
  if (!v || v.shrines.length === 0) return undefined;
  const from = fell && EXTERIOR.test(fell.cellKey) ? fell : v.outside;
  let best = v.shrines[v.shrines.length - 1]!;
  if (from) {
    let bestD = Infinity;
    for (const s of v.shrines) {
      if (s.ex === undefined || s.ey === undefined) continue;
      const d = (s.ex - from.x) ** 2 + (s.ey - from.y) ** 2;
      if (d < bestD) { bestD = d; best = s; }
    }
  }
  return { cellKey: best.cellKey, x: best.x, y: best.y, z: best.z };
}

export function respawnNow(api: PluginApi, player: PluginPlayer) {
  const r = api.config.rules;
  const configured = r.respawnCellKey !== ''
    ? { cellKey: r.respawnCellKey, x: r.respawnX, y: r.respawnY, z: r.respawnZ }
    : undefined;
  // Where they fell. Last resort, but never nowhere.
  const whereTheyFell = api.posOfPlayer?.(player.id);

  // ...BUT NOT ON THE SEABED. A player who drowns fell under water; put back exactly there
  // with full health they drown again on the next breath, and again (backlog 485: six
  // deaths in three minutes). An exterior's water surface is z = 0 everywhere in Morrowind,
  // so a where-you-fell below it comes back at the surface of the same spot: breath
  // restored, able to swim for the shore. Interiors keep their own water levels (OT3-534: the
  // cell water table, api.dryPoint): a settlement, shrine or where-you-fell under an interior's
  // water moves to the nearest dry arrival point of that cell (a door's landing), or gives way
  // to the next choice when the cell has none. The operator's configured point is untouched.
  const dry = <P extends { cellKey: string; x: number; y: number; z: number }>(p: P | undefined): P | undefined =>
    p && api.dryPoint ? api.dryPoint(p) : p;
  const town = api.settlementOf?.(player.id); // ahead of even the configured point
  const settlement = dry(town ? { cellKey: town.cellKey, x: town.x, y: town.y, z: town.z } : undefined);
  const shrine = configured || settlement ? undefined : dry(nearestShrine(api, player.id, whereTheyFell));
  const surfaced = whereTheyFell && !configured && !settlement && !shrine && /^-?\d+,-?\d+$/.test(whereTheyFell.cellKey) && whereTheyFell.z < 0
    ? { ...whereTheyFell, z: 32 }
    : undefined;
  const fellDry = dry(whereTheyFell);
  const dest = settlement ?? configured ?? shrine ?? surfaced ?? fellDry ?? whereTheyFell;
  if (!dest) {
    // No configured point, and no pose yet (died before ever moving). Nothing to send
    // — the client keeps its own position rather than being teleported into the void.
    api.log('warn', 'respawn.no_destination', { id: player.id, name: player.name });
    return;
  }

  // OT3-163: a duel or Arena death was agreed to; it neither weakens nor counts.
  const duel = !!api.diedInDuel?.(player.id);
  const repeatWeak = !duel && weakened(api, player);
  const penaltyWeak = !duel && r.deathPenalty === 'weakened';
  const weak = repeatWeak || penaltyWeak;
  api.sendEvent(player.id, 'PlayerResurrect', { ...dest, restoreHp: true, ...(weak ? { weakened: true } : {}) });
  if (weak) api.chat(player.id, serverLine(msg(repeatWeak ? 'srv.respawn.weakened' : 'srv.respawn.penalty_weakened')));
  api.log('info', 'respawn.sent', {
    id: player.id, cellKey: dest.cellKey,
    via: settlement ? `settlement:${town!.name}` : configured ? 'configured' : shrine ? 'shrine' : surfaced ? 'surfaced' : 'where_they_fell', weakened: weak,
    ...(town && !settlement ? { skipped: 'settlement_underwater' } : {}),
    ...(whereTheyFell && dest === whereTheyFell && !fellDry ? { underwater: true } : {}),
  });
}

/** OT3-294: a downed-mode respawn (core/downed.ts ended the downed state, or the death went
 *  straight to respawn): WHERE is respawnNow's, and the death penalty fires here. */
export function respawnDowned(api: PluginApi, player: PluginPlayer, reason: string) {
  respawnNow(api, player);
  api.respawned?.(player, reason);
}

/** OT3-294: [rules] downed = true. The state machine decides; this plugin says where. */
function onDeathDowned(api: PluginApi, player: PluginPlayer) {
  if (cooldownOf(api).has(player.id)) return;
  const r = api.downed!.onDeath(player.id);
  if (r === 'again') { respawnNow(api, player); return; }
  if (r !== 'respawn') return;
  // Nobody to wait for: told like before (the cell and the party), then home.
  const party = api.partyOnline?.(player.id) ?? [];
  const cell = api.posOfPlayer?.(player.id)?.cellKey;
  const told = new Set([player.id, ...party]);
  if (cell !== undefined) {
    for (const p of api.players()) if (api.posOfPlayer?.(p.id)?.cellKey === cell) told.add(p.id);
  }
  for (const id of told) api.chat(id, serverLine(msg('srv.respawn.fallen', { name: player.name })));
  scheduleOrRun(api, player, () => respawnDowned(api, player, 'straight'));
}

export const respawn: Plugin = {
  name: 'respawn',

  onPlayerDeath(api, player) {
    if (api.config.rules.downed === true && api.downed) { onDeathDowned(api, player); return; }
    // The client resends PlayerDeath every 5 s while dead: a downed or cooling-down player is already waiting.
    const downed = downedOf(api);
    if (downed.has(player.id) || cooldownOf(api).has(player.id)) return;

    // TELL THE PEOPLE WHO CARE. A friend vanishing mid-fight with no message reads as a bug
    // or a disconnect rather than as a death. OT3-176: the same cell and the party only --
    // a server-wide "X has fallen" is noise to everyone else (and a free stalker feed).
    const party = api.partyOnline?.(player.id) ?? [];
    const cell = api.posOfPlayer?.(player.id)?.cellKey;
    const told = new Set([player.id, ...party]);
    if (cell !== undefined) {
      for (const p of api.players()) if (api.posOfPlayer?.(p.id)?.cellKey === cell) told.add(p.id);
    }
    for (const id of told) api.chat(id, serverLine(msg('srv.respawn.fallen', { name: player.name })));

    if (party.length === 0) { scheduleOrRun(api, player, () => respawnNow(api, player)); return; }
    const timer = setTimeout(() => { downed.delete(player.id); respawnNow(api, player); }, DOWNED_MS);
    timer.unref?.();
    downed.set(player.id, timer);
    const secs = Math.round(DOWNED_MS / 1000);
    for (const id of party) {
      api.chat(id, { ...serverLine(msg('srv.respawn.party_member_down', { name: player.name, s: secs })), channel: 'party' });
    }
    api.chat(player.id, { ...serverLine(msg('srv.respawn.party_down', { s: secs })), channel: 'party' });
    api.log('info', 'respawn.downed', { id: player.id, party });
  },

  onPlayerRevive(api, healer, victimId) {
    if (api.config.rules.downed === true && api.downed) return api.downed.spellRevive(healer.id, victimId) ? true : undefined;
    const downed = downedOf(api);
    const timer = downed.get(victimId);
    if (timer === undefined || !(api.partyOnline?.(victimId) ?? []).includes(healer.id)) return;
    clearTimeout(timer);
    downed.delete(victimId);
    const max = api.maxHealthOf?.(victimId);
    const hp = Math.max(1, Math.round((max ?? 40) * REVIVE_HP_FRACTION));
    // Up where they lie: standUp skips the client's teleport; the position is the peer's.
    api.sendEvent(victimId, 'PlayerResurrect', { ...(api.posOfPlayer?.(victimId) ?? {}), standUp: true, hp });
    api.log('info', 'respawn.revived', { id: victimId, by: healer.id, hp });
    return true;
  },

  onPlayerCellChange(api, player) {
    if (api.config.rules.downed === true) api.downed?.onCellChange(player.id);
  },

  onPlayerDisconnect(api, player) {
    const cooldown = cooldownOf(api);
    clearTimeout(cooldown.get(player.id));
    cooldown.delete(player.id);
    if (api.config.rules.downed === true && api.downed) { api.downed.onDisconnect(player.id); return; }
    const downed = downedOf(api);
    clearTimeout(downed.get(player.id));
    downed.delete(player.id);
  },
};
