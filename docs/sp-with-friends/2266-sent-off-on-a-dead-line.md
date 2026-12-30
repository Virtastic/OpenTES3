# 2266: sent off while the line was dead, he stood still for good

- **Where:** `server/src/core/lostwalks.ts`, `[persist] lostWalks`. The rest of [2320](2320-the-scene-ended-while-the-server-was-away.md). Ticket OT3-3627.
- **What the player notices:** Uryn Maren does not go to his ore. Aldam Berendus does not leave his place, and Uryn waits for that. Hroldar the Strange does not lead the way, or
  stops at his first halt. Talking to them changes nothing.
- **Who:** whose line is dead at the moment the script gives the order, and whose page is then loaded anew. The page keeps the script's number ("sent, waiting for the arrival"),
  the order is lost. **Severity:** low. It takes a dead line in those few seconds and a page loaded anew: nothing that happens every day.

## Which quests stop by it (read, not played)

39 scripts of the three games order a walk or a following.

| quest | who | by now |
|---|---|---|
| `CO_6` 40, `CO_6a` 40 | Uryn Maren, Aldam Berendus | **this finding** (for `CO_6` Carnius Magius can be told instead) |
| `CO_9a` 20 | Hroldar the Strange | **this finding** |
| `TR_Champion` | the court | repaired at the login (1477) |
| `TR_ShrineDead` 50, `BM_Trial` 105 | Urvel Dulni, Rigmor Halfhand | repaired at the login (2464) |
| `MS_Adulterer` 20 | Taren Andoren | repaired at the login (1457) |
| `BM_BearHunt1` | the three trackers | the script gives the order again |
| `BM_Water` 50, `BM_Beasts` 50 | the horker, the bear | the quest goes on without them: the water can be found alone, the stone asks for the stage only |
| `MS_WhiteGuar` 50 | the white guar | the quest goes on without it: 60 comes at Ashamanu's body, and 65 is for who did not follow |

The other scripts are scenes, or have a way out that 1476 names. A lost mood or a lost fight leaves somebody calm until the player strikes; no quest stops by that.

## What the server does

At the login: the exact stage, a number that only waits, he lives, and neither a walk (1476) nor a following (414) is on record. For Hroldar's second leg a following that ends at the
first halt does not count.

- **`"report"`, as shipped:** one line in the log, `players.lost_walks`, with who, the old number and the new one. Nothing is written.
- **`"apply"`:** that one number in the character's own record goes one step back, and the script gives the leg's order again. The old number is kept in the log line only. It
  changes stored characters: the maintainer's word first.

**What it really finds, mostly the first leg.** The record of a walk stays after the arrival. When a later order is lost, the next login says "arrived" once more for the leg before, the script
takes it for its own and goes on: one leg is left out, the quest is not stopped (read, not tested).

**Two friends on one walk:** one of them can be in this state while the other's walk goes on. With "apply" the page orders its leg again: he makes a detour, and nobody is stuck by it.

- **A false alarm is possible:** when the server tells the arrival again by itself after that login, he goes on without help. Only a character the log names at a SECOND login really
  stands still. Look for that before `"apply"` is asked for.
- **One login late:** the number of a closed page arrives after the login of the next one, so it is found at the login after that.
- **Not written:** to keep the state from arising at all. The server would have to refuse such a number of a closed page, with no order beside it. Worth it only if the log shows somebody.
- **Proof:** `server/test/lostwalks2266.test.ts`: every number, the cases in which nothing may change, the three settings, and the retail scripts themselves. Green. Not played.
- **Needs:** server image.
