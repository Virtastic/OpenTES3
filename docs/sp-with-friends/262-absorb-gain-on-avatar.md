# 262: Absorb Attribute/Skill cast at a peer NPC fortifies the caster's avatar, never the player

| | |
|---|---|
| Category | magic, sim peer (the player's own casts at the world) |
| Severity | medium: half of every Absorb Attribute/Skill spell (Mysticism school; sold, enchanted, and on several artifacts) did nothing for the caster |
| Who | every player casting Absorb Strength, Absorb Speed, Absorb Skill... at an NPC or creature (or at a friend) |
| Status | fixed, unbaked (OT3-1717); caveats closed by finding 264 (OT3-1725) |
| Ticket | OT3-1717 (child of OT3-1063) |

## Where

- `openmw/apps/openmw/mwmechanics/spelleffects.cpp`, the puppet seam in `applyMagicEffect`: an effect a local caster
  lands on a puppet is not applied locally; it is forwarded (`MWMP::recordMagicHit`) and marked applied.
- `openmw/files/data/scripts/mp/combat.lua` `MP_CombatSpellHit` (peer): applies it with `caster = puppetObjOf(attackerId)`,
  the caster's AVATAR.
- `applyActorMagicEffect` AbsorbAttribute/AbsorbSkill: `damageAttribute(target)` and `fortifyAttribute(caster)`.

## What

A casts Absorb Strength 10 for 30 s at a Hlaalu guard. On the peer the guard loses 10 Strength and A's avatar gains 10;
A's own Strength (the one the player's sheet, carrying weight and melee damage on A's screen use) does not change.
Absorb Health/Magicka/Fatigue are per-tick dynamic transfers and are not covered here.

## Reproduce

1. Cast Absorb Strength at any NPC. 2. A's stats window: Strength unchanged (vanilla: +N for the duration).

## Root cause and fix

The forwarded hit carries the roll (`hit.mMagnitude`), but only the target's half ever travels. The seam now keeps the
caster's half on the local player (`MWMP::keepsAbsorbGain`: the caster is the local player, a client, not own gear,
Absorb Attribute or Skill): it stores the roll on the puppet's instance (`effect.mMagnitude`), fortifies the player,
and adds it to the puppet's MagicEffects. The puppet's copy of the spell ticks down untouched, so on expiry
`onMagicEffectRemoved`/`removeMagicEffect` take the same amount back off the player (vanilla code) and net the puppet's
MagicEffects to zero. Before, `mMagnitude` stayed 0 on the seam, so the expiry took nothing back either.

Caveats: the gain does not wait for the peer's verdict (a refused hit or a reflect on the peer still fortifies the
caster); a puppet deleted before the instance expires leaves the fortify until relog (attributes come from the record).

## Proof

`server/test/absorb-caster-gain.test.ts` (source check on the seam + the predicate; fails before: no keepsAbsorbGain).
syn-hooks ok with and without `-D__EMSCRIPTEN__`. Harness: unproven (engine rebake).
