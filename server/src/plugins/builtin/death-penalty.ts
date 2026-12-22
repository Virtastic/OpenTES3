// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Death-penalty seed: [rules] deathPenalty = "none" is the only M2 mode, so this is a
// deliberate no-op hook — the extension point (gold loss, skill drain, item drop) for
// operators and later milestones.

// OT3-294: with [rules] downed a death is only "going down"; the penalty lands when the
// player really RESPAWNS (onPlayerRespawn: bleed-out, give-up, wipe, disconnect), never on a
// revive. The OT3-175 weakening lives in respawnNow, which only runs on a respawn either way.

import type { Plugin, PluginApi, PluginPlayer } from '../api';

function apply(api: PluginApi, player: PluginPlayer): void {
  if (api.config.rules.deathPenalty === 'none' || api.config.rules.deathPenalty === 'weakened') return;
  api.log('warn', 'death_penalty.unknown_mode', { id: player.id, mode: api.config.rules.deathPenalty });
}

export const deathPenalty: Plugin = {
  name: 'death-penalty',
  onPlayerDeath(api, player) {
    if (api.config.rules.downed === true && api.downed) return; // onPlayerRespawn instead
    apply(api, player);
  },
  onPlayerRespawn(api, player) {
    apply(api, player);
  },
};
