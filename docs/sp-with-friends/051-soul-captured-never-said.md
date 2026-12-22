# 051: A soul the player trapped was never announced: no "Soul captured"

| | |
|---|---|
| Category | magic, sim peer, messages (vanilla feedback lost) |
| Severity | low-medium: Soul Trap is the way to fill gems for enchanting and recharging; the player is never told it worked and has to open the inventory to find out |
| Who | every player who kills a creature under their own Soul Trap (spell, scroll or enchantment) |
| Status | fixed, unbaked (0b2346b78). Engine (client Lua). Scenario s1339 (da39b9947, pass 21) plays it end to end, not run |
| Ticket | OT3-1063 (pass 20, from queue item 1: "can a player enchant with a soul gem they filled in game?") |

## Where

- `openmw/apps/openmw/mwmechanics/actors.cpp` `soulTrap`: on the death of a creature under Soultrap, the engine fills
  the smallest fitting empty gem of the effect's CASTER and says `#{sSoultrapSuccess}` only when that caster is the
  engine's own player.
- `openmw/files/data/scripts/mp/combat.lua` `MP_CombatSpellHit` (peer side): a player's spell is applied to the
  creature with `caster = deps.puppetObjOf(attackerId)`, the player's avatar body on the peer.
- `server/src/core/playerstate.ts` `handleAvatarItemStatesBatch`: the peer's report of the avatar's item states; the
  soul is the peer's outright and is forwarded to the owner as `SelfItemStates`.
- `global.lua` `MP_SelfItemStates`: the owner's engine writes those states onto its own stacks.

## What

In the single-player game, a creature that dies under your Soul Trap fills your gem with a flash, a sound and the
message sSoultrapSuccess (Morrowind.esm's own words: "Your have trapped a soul", typo and all; "Soul captured" is how this
note first paraphrased it). Here the creature dies on the sim peer, the caster is your avatar there, the avatar's gem is
filled, and the peer's engine checks "is the caster my player?": no. The soul then reaches your own gem through the
item-state forward, silently. (The flash and the sound are spawned on the peer too.)

## How to reproduce (read from the code)

1. Carry an empty common soul gem; cast Soul Trap on a mudcrab and kill it within the duration.
2. Single player: "Your have trapped a soul". Here: nothing on screen; the gem in the inventory holds the mudcrab a second or two
   later.

## Can a player enchant with a gem they filled in game? (the coordinator's question)

By the code, yes: the peer fills the avatar's gem, the server takes the peer's soul (never the client's claim), forwards
it, and the client writes it on its own stack (applyItemStates); the enchanting window then sees a souled gem. The
s1335 refusal was the scenario's own setup (finding 050, part 1). But no scenario plays this end to end: s466 and s1030
put souls on the record by staff command or take a content-placed filled gem. Pass 21 wrote it: s1339 (da39b9947) has A cast the retail Soul Trap
(touch, 60 s) for real at Seyda Neen's placed mudcrab and B land the kill; A's engine gem and A's stored record must
hold the mudcrab, A must be told the GMST line exactly once and B nothing (B's gem stays empty), and after A's relog
the soul stays and the line is not said again. Not run: it needs the engine bake with 0b2346b78.

## Root cause

The engine's player-only message branch runs where the caster is not the player; the multiplayer path that carries the
result (the item-state forward) said nothing.

## Fix (0b2346b78)

`MP_SelfItemStates` counts, per record, the units holding a soul before and after it applies the peer's states
(`reconcile.soulUnits`); when any rose, it says `core.getGMST('sSoultrapSuccess')` once for the report through
`notice()`, the same path the disease line (`sMagicContractDisease`) takes for the same reason. It is the game's own
line; nothing is added to the HUD. A report only ever restates or lowers what the client holds otherwise (a soul is
never written away, and a stack the client changed since is described by the record, OT3-278), so a rise is a capture.

## Proof

Lua runner 4028 passed: a finding-051 block runs the real handler against stubs: an empty gem the report fills says
the GMST line once (the runner's stub says "Soul captured."), a gem that already held the soul and a wear-only report say nothing, two gems filled in one
report say it once. 2 of its checks fail on the old global.lua.
