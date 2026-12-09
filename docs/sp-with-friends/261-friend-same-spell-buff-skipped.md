# 261: A friend's buff of a spell the player already has running never reaches the player

| | |
|---|---|
| Category | magic, sim peer (friend-cast spells) |
| Severity | medium: a friend's Fortify/Resist/Shield of the same record as the player's own does nothing until the player's copy ends |
| Who | every party where friends buff each other with the same spells (common: both bought Fortify Strength from the same trainer) |
| Status | fixed, unbaked (OT3-1715): peer Lua (peer image) |
| Ticket | OT3-1715 (child of OT3-1063) |

## Where

`openmw/files/data/scripts/mp/avatars.lua` `avatarEffectsTick`: an active instance on the avatar was the owner's own
when its RECORD id was in `ownerActive[id]` (`known[sp.id]`), and only other instances were reported to the owner.

## What

B casts Shield on self (relayed to B's avatar on the peer). A casts the same Shield record on B: it lands on B's
avatar. Vanilla stacks it: `ActiveSpells::addToSpells` (activespells.cpp) merges only an instance with the same source
spell AND the same caster, so a second caster's copy is a second instance. On the peer it was a second instance too,
but the tick skipped it as "the owner's", so B never got A's Shield, until B's own copy expired and the record left
`known` (by then most of A's copy had run out too).

## Reproduce

1. B casts a buff on self. 2. A casts the same spell on B while it runs. 3. B's active effects show one instance.

## Root cause and fix

The record id cannot tell the owner's copy from a friend's. The owner's copies are put on the avatar with
`caster = p.obj` (global.lua MP_AvatarActiveSpells); a friend's has the friend's avatar (or an NPC) as caster.
`reconcile.ownerInstance(knownRecord, casterId, bodyId)` decides by caster (no caster readable: the old record rule),
and the tick uses it for both the owner-seen set and the world-add report. The owner's client already stacks a peer
add (`identity.applyPeerEffect`, stackable, its own instance claim), and a peer remove takes only a peer instance
(OT3-820), so the friend's copy expiring never strips the player's own.

## Proof

Lua runner: `avatar instance: the owner's own copy by caster; ...` and the source check on avatarEffectsTick (both fail
before: no `reconcile.ownerInstance`). Harness: unproven (needs a peer image rebuild).
