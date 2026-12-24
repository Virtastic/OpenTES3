# 1464: after switching script classes on, two quests stayed stuck for whoever had played there before

- **Where:** `server/src/core/leftdead.ts` (new), called from the two-second pass in `server/src/server.ts`. **Ticket:** OT3-2685.
- **Who:** characters who killed a spriggan of Raven Rock's grove (`CO_10`) or did the Rite of the Wolf Giver (`BM_WolfGiver` 110) with
  `[sharing] scriptClasses` off, as live has been since November. **Severity:** high for them: in the Rite they stay a werewolf for good.

## What the player would have seen

The switch is turned on, they come back, and nothing changes. The spriggan or the innocent is dead and gone, and the quest waits for another death.

## Cause

The scripts order `Resurrect` once and remember it. With the switch off the server refused that order (finding 184). The Rite's script has its mark
stored with the character (`disabling` 2), and a hidden body runs no script, so nobody gives the order again.

## Fix

With script classes on, the server gives the order itself: the character stands in sight of the place, the quest is at the stage that waits for
the next death (`CO_10` 10 to 29, `BM_WolfGiver` 110 to 119), and the actor has been dead for them for 15 seconds. She rises as their own copy and
attacks, and her next death is counted by the script as always. A spriggan whose third death is stored, and an innocent killed twice, stay dead.
It also helps with the switch on, when a page is lost between the order and the rise.

## Two friends

The first version of this fix raised a spriggan again for two friends after her last death. Her script's count (`deathvar`) was stored for the leader
only. The friend had the death without the count, so she rose for the friend after 15 seconds, and for the leader too, since a rise is shared. Now:

- Without a stored count, the deaths counted for the character decide. A friend beside is counted too, also when only the leader struck (measured on the server).
- Nobody rises while a friend who shares the death, and for whom it was the last one, stands there. The one who missed a death gets the rise when that friend has left.
- One late rise for each actor and visit. If it does not take, it comes again after leaving the place and coming back.

The innocent of the Rite was not affected: both friends had two deaths counted.

## Proof

`server/test/leftdead1464.test.ts`: the server is started with the switch off, she dies, it is started with the switch on, she rises (fails without
the fix), dies again, and the count is two. The same for a spriggan, beside one who has died three times. Two friends in a party, at the
grove and at the Rite: after the last death nobody rises (failed for the spriggan before). Server only. Not played in a browser:
s2172 (PASS on 36aaf16f6, 24 December) plays the grove with the switch on from the start, and the rescue of this finding was not needed there.

## The switch and stored characters

On the live build's own data (`upgraderehearsal.test.ts`, synthetic characters written by 8093645c): with the switch on everybody is told exactly what
they are told with it off, plus the table of the classes, and what is stored is the same. Switched off again, nothing differs either. One thing may stay
on a character from a time with it on: a quest's fight they left (`calledOut`, finding 1378). With the switch off it is still given again, once.
