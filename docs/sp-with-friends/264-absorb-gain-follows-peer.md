# 264: an Absorb's caster gain did not follow the peer: refused or reflected hits still paid, Health/Magicka/Fatigue paid nothing

| | |
|---|---|
| Category | magic, sim peer (the player's own casts at the world and at friends) |
| Severity | medium: free stats on a refused or reflected Absorb; no heal from Absorb Health at all |
| Who | every player casting Absorb spells at an NPC, creature or friend |
| Status | fixed, unbaked (OT3-1725): engine C++ + client Lua (engine rebake), peer Lua (peer image), server |
| Ticket | OT3-1725 (child of OT3-1063); closes finding 262's two caveats (OT3-1717) |

## What

Finding 262 kept the caster's half of Absorb Attribute/Skill on the local player at the puppet seam. Two gaps:
(a) the gain came before the peer's verdict, so a hit the server or peer refused (story actor, fork gate, mind
refusal, PvP veto) or that the target reflected, absorbed (Spell Absorption) or resisted still fortified the
caster in full; (b) the gain was tied to the LOCAL copy of the target, so a copy deleted before the effect
ended (the target walked out of view, a cell change) kept the fortify until a relog. And Absorb Health, Magicka
and Fatigue had the same avatar-only problem: the peer moved the points to the caster's avatar, whose bars the
owner overwrites, so the player never healed.

## Reproduce

1. Cast Absorb Strength at Vivec's guard spared as a story actor (or at an NPC with Reflect): Strength goes up anyway.
2. Cast Absorb Strength 10 for 60 s at an NPC and run out of the cell: Strength stays +10 until relog.
3. Cast Absorb Health 10 for 5 s at a mudcrab while wounded: the crab loses 50, your Health does not rise.

## Root cause and fix

The peer is the authority on whether and how the hit landed. `combat.lua` MP_CombatSpellHit now watches a target
an Absorb was applied to (`combat.noteAbsorbTarget`, at most 16 per attacker). Each `avatarEffectsTick`,
`combat.absorbReport` reads the target's active spells whose caster is the avatar (`reconcile.absorbSum`) and sends
`absorb = { lv, levels = { {stat='attr:strength', mag} }, dyn = { {stat='health', amt} } }` in the avatar's
AvatarEffectsBatch entry: the whole set of Absorb Attribute/Skill levels when it changes, and the dynamic points
transferred since the last tick (rate x elapsed, fractions carried). The server checks shape and bounds
(`absorbReportOf`) and forwards SelfAbsorb to the owner; `identity.applyAbsorb` applies the level set as modifier
deltas against what it applied before (`identity.absorbLevelDeltas`) and adds the dynamic points (capped at max).
The seam's local gain (`MWMP::keepsAbsorbGain`) is removed. No instance on the peer (refused, reflected, absorbed,
resisted) means no gain; the gain ends when the peer's instance does, whatever happens to the local copy.
Modifiers are never saved, so a relog starts at zero and the next report sets it again while the instance runs
(a relog gives the peer a new avatar object, so a gain from a hit before the relog ends there; vanilla would keep it).

## Proof

`server/test/absorb-caster-gain.test.ts` (seam has no local gain; absorbReportOf bounds; wiring; fails before:
no absorbReportOf, seam has keepsAbsorbGain). Lua runner: absorbSum, absorbLevelDeltas (4447 passed, 0 failed).
syn-hooks ok. Harness: unproven (engine rebake + peer image).

**Correction (finding 265, OT3-1728):** the dynamic half was already paid by the peer's engine on the avatar and
reached the player through SelfStats; adding `dyn` on the owner paid it twice. applyAbsorb no longer adds it.
