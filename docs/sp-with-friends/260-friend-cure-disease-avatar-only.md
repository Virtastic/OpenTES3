# 260: A friend's Cure Common Disease Other cures only the avatar; the player keeps the disease

| | |
|---|---|
| Category | magic, sim peer, diseases (friend-cast spells) |
| Severity | medium: the retail healer spell for curing a companion does nothing for a friend; the disease's attribute loss stays and comes back at every relog |
| Who | every party where one player cures another's disease with a touch/target spell |
| Status | fixed, unbaked (OT3-1708): peer Lua (peer image) + server |
| Ticket | OT3-1708 (child of OT3-1063) |

## Where

- `server/src/core/combat.ts` `resolveOwner`: a spell on a player who drives the input tier is applied by the world
  peer to that player's AVATAR (Phase 4B), harmless spells included.
- `openmw/files/data/scripts/mp/avatars.lua` `avatarEffectsTick`: reported spells the avatar GAINED (a bite's disease)
  and active effects added or removed, never a spell the avatar LOST.
- `server/src/core/playerstate.ts` `handleAvatarEffectsBatch`: had no removal of spells.

## What

A casts "Cure Common Disease Other" (Morrowind.esm, sold by healers) on B, who has Ataxia. The cure lands on B's avatar
on the peer and takes Ataxia off it. Cure effects are instant, so no active effect is relayed back. B's own body,
spellbook and record keep Ataxia (Personality -N), and the next doc does not re-add it to the avatar (only new spells
are added), so the avatar and the player disagree for good.

## Reproduce

1. B catches a common disease. 2. A, beside B, casts Cure Common Disease Other on B. 3. B's magic menu still lists
the disease; relog keeps it.

## Fix

The peer remembers each avatar body's spells from the last tick; a disease or blight that was there, is gone, and is
still in the doc (so not a shed the doc asked for) is reported once as `spellsRemove` (`reconcile.worldCuredSpells`).
The server drops it from the record (only a spell the record held), stamps `spellCuredAt` so a stale add cannot bring
it back, and sends the owner `SelfSpells {remove}`.

## Proof

- `server/test/avatarstats.test.ts` "a disease the world cured on the avatar leaves the record and the owner's book"
  (times out before the fix; 44/0 after).
- Lua runner: "world-cured spells: ..." and "avatarEffectsTick reports world-cured spells as spellsRemove".
- Needs a peer (tier2) rebuild; no engine rebake (peer-only Lua path, server). Scenario: `s1607-friend-cures-disease-sticks.mjs`
  (unrun): B has ataxia, A casts the retail Cure Common Disease Other at B for real, the record drops it and keeps it
  dropped across B's relog.
