# 176: An NPC's BecomeWerewolf from a client-class script turned only the client's puppet; the sim peer's actor fought as a man

| | |
|---|---|
| Where | Bloodmoon: Hircine's hounds on the Wild Hunt (`bm_werewolf_wildhunt`..4, wildwereScript), the Skaal village siege (`bm_werewolf_skaal*`, skaalwere1-6Script), the bear hunt werewolf (werebearhuntScript), Tharsten Heart-Fang's turn at BM_WildHunt 62 (heartfanghuntScript) |
| Who | everyone, alone or with friends (the sim peer holds every NPC) |
| Severity | high: the Hunt's hounds and the siege werewolves cannot hurt a player's health with their claws, and their look disagrees with their blows |
| Ticket | OT3-1652 (child of OT3-1063) |
| Status | open (fix plan below; not implemented this pass) |

## What happens

All four scripts are client-class (script-classes.json `run: client`, they read the player) and call
`BecomeWerewolf` on their own NPC. `OpSetWerewolf` (openmw/apps/openmw/mwscript/statsextensions.cpp) calls
`MechanicsManager::setWerewolf` on whatever the ref is, with no `MWMP::ordersPuppet` check, unlike AI, combat,
stats, spells and resurrect (OT3-291). On a client that ref is an AI-off puppet: it turns into a wolf there. The
sim peer never runs a client-class script, so the authoritative actor keeps its human form: no unequipAll, no
`werewolfrobe`, and in `combat.cpp` its hand-to-hand is not a claw (`healthdmg` is set only when the attacker
`isWerewolf`), so an unarmed hound drains fatigue only. Nothing in mwmp/, the mp Lua or the server handles an NPC's
werewolf state (grep: only the avatar paths, OT3-348/899/1028).

## How to reproduce (read, not run)

BM_WildHunt 30 (hircine1Script), walk into the Mortrag Glacier outer ring among `bm_werewolf_wildhunt`. Every
client shows wolves; the peer's log/stats show NPCs with isWerewolf false; a hound's hit lowers fatigue, not health.
Heart-Fang at 62: wolf on screen, a man with his gear on the peer.

## Fix plan

New order kind `werewolf` {on}: the engine records an mOrder note in OpSetWerewolf when ordersPuppet (and still
applies it locally for the look); `isEffectKind` adds it; server core/scriptorders.ts ORDER_KINDS,
ORDER_ONLY_KINDS, SELF_KINDS and orderArgsOk (`on` boolean), worldstate SCRIPT_EFFECT_KINDS, idempotent per actor
(wildwereScript calls BecomeWereWolf every frame); the holder's scriptorders.lua calls a new `mp.setWerewolf` binding
(setWerewolf on the peer's actor). The actor stream should carry the flag so a late joiner's puppet matches.
Proof: scenario s1575 (a hound's claw takes health; Heart-Fang on the peer is a werewolf after 62).
