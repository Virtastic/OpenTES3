# 200: The thief's own companion (or a party friend's) shouts "Thief!" at them for everyone

| | |
|---|---|
| Category | crime and witnesses; followers; parties |
| Severity | low: a voice line only (no bounty, no fight), but a companion turning on its leader breaks the fiction for every viewer |
| Who | every player with a companion, or partied with a friend who has one, who steals or pickpockets in view of a witness |
| Status | fixed, unbaked (client Lua, engine rebake; OT3-1702) |
| Ticket | OT3-1702 (child of OT3-1063) |

## What

A theft is judged on the thief's own client; OT3-510 then has the sim peer pick a bystander to shout
"Thief!" so everyone nearby hears it (`actors.lua` `MP_CrimeShout`). The peer takes the live NPC
nearest the thief's avatar within fAlarmRadius, excluding only players' bodies. A companion stands at
its leader's shoulder, so it was usually the nearest NPC: the thief's own companion, or a party
friend's, shouted "Thief!" at its own side.

In single player a follower is never a witness (`MechanicsManager::canReportCrime`), and since finding
022 neither is a party member's companion. The shout broke that rule.

## How to reproduce

1. Recruit a companion (or party up with a friend who has one).
2. Steal in sight of a shopkeeper, with the companion closer to you than any townsperson.
3. Every viewer hears the companion say its 'thief' line (peer log `thief shout for #N: <companion>`).

## Fix

`MP_CrimeShout` skips an NPC whose follow/escort leader (`actors.followerLeaders()`, from the peer's
`followersOf`) is the thief or a member of the thief's party (`forkrule.friendlyBy` with the PvpPairs
party table in the mpStory section, as companion.lua and combat.lua read it). A companion of an
unrelated party is a bystander like any other.

## Proof

Lua runner, OT3-510 block: three `finding 200` checks (own companion nearest: the bystander shouts;
party friend's companion: skipped; another party's companion: shouts). The first two fail before the fix.
