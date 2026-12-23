# 1478: the robots' fight for your bet got lost, and the quest could never go on

- **Where:** `server/src/core/calledout.ts` (`foe`), `scriptorders.ts`, `server.ts`, `PlayerDoc.calledOut`; `stuckrepair.ts` (`BOTS`).
- **Who:** everybody, alone or with friends, who bets on Ignatius Flaccus's robots (Mournhold, MS_BattleBots1). **Ticket:** OT3-3193.
- **Severity:** high for the two robot quests, for good; the stake (50, 250 or 1000 gold) is gone.

## What the player sees

They pay, and the robots fight for one to two minutes (estimate of finding 472). If that fight gets lost, both robots stand still. Ignatius says
"Enjoying the fight?" and goodbye, always. MS_BattleBots1 stays at 20. MS_BattleBots2 asks for 60 and never opens.

## Why nothing helps

- Each robot's script sets it on the other once. Its variable `fight` is kept with the character, also over a reload (finding 1390).
- His next line needs a dead robot. The robots stand behind a force field that blocks, and only MS_BattleBots2 takes it down.

## How the fight gets lost

| what happens | known how |
|---|---|
| the simulator starts again, alone or with the server | the server never said the order again: test |
| a robot falls while the bettor is out of the house (a stranger or a friend is in it) | nobody has the result, and the robot stands up again: test |
| the bettor bets while a robot lies there from a stranger's bet | the order goes to a dead robot: test |
| the bettor walks out or reloads, and the house is empty | the server said nothing on their return: test. By reading, the simulator only pauses the fight and it goes on; not played |

## Fix

Finding 1378 keeps a script's fight against the player on the character's record. A quest script's fight between two others is now kept there too, and is given
again after a walk out, a reload, or a restart of either program. Said to two who are still fighting, it changes nothing.

- **One fight, one result per bet.** It is forgotten as soon as either of the two is dead for the character, when the script calls it off, or when
  a quest the script reads has moved on.
- While one of them lies there from somebody else's fight, it waits until they stand (2 game hours, about 4 minutes).
- Two strangers who bet at the same time watch one fight. Each has the death on their own record, and Ignatius pays each by their own bet (his variables are
  the character's own).
- A friend beside the bettor, or one who comes in late, has nothing kept and gets no result: they can still bet themselves (finding 472). That now holds however long
  the fight lasts; the server used to forget after two minutes whose fight it was.
- Whoever a quest brought in from another place (the arena) has their death on record where they live. Both places are asked, also for 1378's fights against
  the player: a beaten opponent of the arena could be stood up again. Every one of them moves the quest on as he dies, which ends it too, so it only
  showed when that line did not arrive.
- Only fights of scripts that read a quest, and only when the scanner lists the other one as one ref in that cell. A fight with the player is never pushed out of
  the record by one of these.

## Who lost their stake on the live build

The live record holds the bet, the robot they chose and that the fight is on: lines of talk write these. By reading, it does not hold `fight`, so with this release their
page orders the fight again when they walk in, and they get the result of the bet they paid for. If a record does hold it and no such fight is kept, the login
sets it back once (`players.stuck_repair`, finding 1478). Whose page had forgotten the bet itself cannot be helped from the record. Not checked on live records.

## The other fights and casts, counted from the retail scripts

- **Casts:** 55 scripts. Two make a person cast (Larienna Macrina heals the player, Gaenor himself), the others are stones, traps and rings. No quest waits for one.
- **Fights against the player:** 53 scripts. Kept since 1378; the two cases with a restart of the server are new in `questfightleft1378.test.ts`.
- **Between two others:** 46 scripts and 7 lines of talk. The robots are the only case found where the quest cannot go on. In the others the script says it again, or the
  player can do the killing. One of those is ugly without the fix: the duel in the Arena (HR_CowardDisgrace 50), where the player had to kill somebody themselves.

## Not mended

- One order per attacker is kept: Coventina is set on three (CO_8 10), and only the last is given again. The player can fight her themselves.
- Rigmor and the wolves (BM_Trial 105, Bloodmoon's main quest: Tharsten waits for his death). The wolves are ordered in the open, Rigmor is listed only
  in the hut in the village, so the fight is not kept (counted from the tables by the second reader). The player can kill Rigmor themselves.
- Fights a line of talk begins (Hlormar and Sosia, Therana and Ra'Zahr) are not kept. No quest waits for one.

## Proof

- `server/test/botfight1478.test.ts`: a real server with scripted simulators, nine cases. Seven fail without the fix; two strangers at once and the friend beside
  the bettor were right before and still are.
- `arena1478.test.ts`: the dead who live elsewhere, three cases; all fail without that line.
- `stuckrepair942.test.ts` "finding 1478".
- Not played. `s2064` plays the bet with two friends; the bettor leaves the house for 10 s in the middle of the fight (a verdict line of its own); unrun.
