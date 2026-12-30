# 1476: a restart of the server in the middle of a walk: the person stood still and the quest waited for good

- **Where:** `server/src/core/walkorders.ts` (new), `scriptorders.ts` (`aiKept`), `aiwaits.ts`, `worldstate.ts` (`sayArrived`, `copyPlace`, `walkAgain`), `phase/fork.ts` (`at`),
  `persist/playerstore.ts` (`walkOrders`); simulator Lua: `scriptorders.lua`.
- **Who:** everybody, alone or with friends, whose quest has somebody on the way when the server starts again. That is every release and every crash of it.
- **Severity:** high. **Ticket:** OT3-3077. Finding 703 named it as not mended.

## What the player sees

| what started again | the person | the script |
|---|---|---|
| the simulator (finding 2001) | the player's own copy stands where it was a few seconds before, and does not walk on | waits for good |
| the server (the simulator with it) | is back at home, as everybody's | waits for good |

The script gives its next order only after the arrival. With script classes on, a reload of the page does not help: the script comes back in the same step.

## Where it stops a quest

35 scripts of the three games ask `GetAiPackageDone`. The table is read from the retail scripts, not played. "None read" means that the script itself shows no other
way; a line of dialogue may still have one.

**The quest stops at**

| stage | who walks | script | way out |
|---|---|---|---|
| `CO_6` 40, `CO_6a` 40 | Uryn Maren to his ore | `ColonyUryn` | none read |
| the same two | Aldam Berendus: Uryn goes on only when Aldam is 1600 units away | `ColonyAldam` | Aldam's death |
| `TR_Champion` 20 to 80 | six of the court to the walls; then the duel begins, and until then the doors are barred | `karrodMovement` | attack Karrod first (finding 703) |
| `TR_ShrineDead` 50 | Urvel Dulni to the shrine, 2 legs | `dulniScript` | none read |
| `MS_Adulterer` 20 | Taren Andoren to the meeting, 4 legs, then 30 is written | `tarenScript` | his death (120) |
| `BM_Trial` 105 | Rigmor Halfhand to the ring; then the wolves attack him | `rigmorScript` | none read |

**It goes on in another way**

| stage | who | script | how |
|---|---|---|---|
| `BM_BearHunt1` 25, 45, 60 | the three trackers | `trackerScript` | walk more than 500 units from Rolf and come back: the orders are given again |
| `TR_Assassins` 85 | the assassin in the Queen Mother's rooms, 8 legs | `barAssScript` | step 400 units back: they attack |
| `BM_Ceremony2` below 50 | Skaal hunters on their way to the totem | `hunter2Script` | they can be killed where they stand |
| `MS_Lookout` 20 | Fargoth, 7 legs | `lookoutScript` | the stump can be searched without him |
| `CO_12a` 30 | a guard back to his post, after which 100 is written | `ColonyAssassin` | the player's own arrow leads to 40 |
| `MG_Sabotage` 10 | Galbedir away from her desk and back | `galbedirScript` | leave the place and come back |

**Only a scene:** Velyna Seran (`velnyaWalkScript`), Hentus Yansurnummu, Mehra Milo (she walks as herself since 2465, and her walk is kept since 2509), Mitanne Limax, Arnsa Thendas.

**Escorts, kept already (finding 414):** Hroldar (`CO_9a` 20) and the horker (`BM_Water` 50) have an `AiEscort` with a destination. The other scripts of the 35 ask it
of somebody who follows the player. `CharGenWalkNPC` (the guard on the prison ship) was not looked at.

## Root cause

The order lived in the simulator only, and what the server knew of it (the copy, its place, who waits for whom) in memory only. Finding 2001 mends the restart of the
simulator alone: the server tells the next one. When the server itself restarts, nothing of that is left.

## Fix (on top of 2001)

- **The order is kept** in the character's record, with where the copy stands and whether it has arrived.
- A walk that this server has not heard of is put, once, with what no simulator has heard (2001's `unheard.ts`), and is told from there. So only one place tells a
  simulator anything. A later word of the same script counts instead. The copy begins where it stood. After a crash that place can be up to 45 s old.
- **The arrival belongs to that order**, as finding 1475 has it. Of two friends the second one's order is the repeat it always was.
- **He had arrived already:** that is told at the login, before the page gets the place, and nobody is sent again.
- **What has happened since counts:** whoever goes with the player by now (also by a line of dialogue), was sent home or stopped on the way, or is dead for them, is not sent again,
  and nobody is told that he arrived. A pause on the spot after an arrival keeps his place for the next leg.
- A walk that nobody takes is offered five times. It stays on record for the next start of the server.
- **The simulator** keeps an order given again, 2001's too, for up to 60 s, not 10, while the place is still loading. Up to 256 such orders wait in places of
  their own, so that a restart with many people on the way loses none, and an order said now still has its place. One said now to somebody
  who waits for an old one waits as long and comes after it (from the review).
  With more than 32 waiting they are looked at four times a second: 256 cost 8 to 34 ms a look (measured in the runner's Lua 5.1 on a busy machine).

## Not mended

- A walk that began before this build is not in the record (finding 1477 has the one quest that stays stuck after a reload).
- A cast said in the seconds before a restart of the server is lost. No quest hangs on one (read: 55 scripts cast; only two of them make a person cast).
- A fight is not lost: one against the player is kept since finding 1378, one between two others since finding 1478.

## Proof

- `server/test/walkrestart1476.test.ts`: a real server with scripted simulators. Ten legs and two friends, the server restarts on the fifth; the arrival nobody heard;
  the script's own order; script classes off; the players back before the simulator; who has joined
  the player, was sent home, was stopped or has died since. Four of the first six failed with 2001 alone; the stopped and the dead one failed on the first form of this fix. Lua runner "finding 1476".
- The same ten legs with a restart of the simulator alone are in that file too; finding 2001 is what mends that.
- Not played. `s2220` (written, unrun) restarts the server in the middle of Fargoth's walk; `s2218` kills the simulator alone (finding 2001).
