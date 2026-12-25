# 263: A friendly cast with Open or Soultrap beside its heal is dropped whole by the server

| | |
|---|---|
| Category | magic, combat relay (friend-cast spells) |
| Severity | low: custom spells and enchantments only (no retail spell mixes a heal with Open/Lock/Soultrap/Telekinesis/mind/teleport effects), but the whole cast silently did nothing |
| Who | players casting a spellmaker spell or an enchantment with such a mix at a friend (or a Command/Frenzy Humanoid mix at an NPC) |
| Status | fixed, unbaked (OT3-1721): client Lua (engine rebake) |
| Ticket | OT3-1721 (child of OT3-1063) |

## Where

- `server/src/core/combat.ts` `spellHit`: any claimed effect in `EFFECTS_NEVER_ON_PLAYERS` (or `_ACTORS`) drops the
  whole CombatSpellHit ("effect not allowed on target").
- `openmw/files/data/scripts/mp/combat.lua` `onPuppetSpellHit` (the sender): under PvP off it kept only the effects
  worded beneficial; Open, Lock, Telekinesis are not harmful, so they stayed in the claim.

## What

A makes "Mend and Open" (Restore Health 20 + Open 20, on touch) and casts it at B. The hit on B's puppet is forwarded
with both effects; the server refuses the claim because of Open, so B is not healed. The same under PvP on, and for
a burn + Soultrap at a player (dropped whole, the burn too).

## Reproduce

1. Spellmaker: Restore Health + Open, on touch. 2. Cast it at a friend. 3. The friend's health does not rise; the
server log has `combat.dropped ... effect not allowed on target`.

## Root cause and fix

The server's early drop is per claim (a guard against a modified client), and the owner already refuses those effects
per record (MP_CombatSpellHit). The honest sender now leaves out what never lands on the target kind
(`combat.landableEffects`, the same tables keyed like the server's `effectKey`), recomputes the beneficial word from
what is left, and sends nothing when nothing is left. The server stays strict.

## Proof

Lua runner: `PvP off: heal + Open on a friend sends the heal alone ...`, `...and an Open alone ...`, `PvP on: a burn +
Soultrap ...` (the first and third fail before: the claim carried Open/Soultrap). Harness: unproven (engine rebake).
