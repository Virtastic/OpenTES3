# 1648: the liches of the Shrine of the Dead were the leader's alone, though both friends were sent to kill them

- **Where:** `server/src/phase/stageenable.ts` (`gatedEnableRefs`), `server/src/phase/effectcheck.ts` (`GatedEnable.own`),
  `server/src/core/content-table.ts` (`phaseRefsOf` says who is only a visitor in a cell).
- **What:** an object that hides itself by its own script until a stage is given to a character by the server when they take that stage
  (OT3-794). That was done only for a record that stands exactly once in the world. The five liches are one record, so the server gave them to
  nobody, and waited for each character's page to say that it had shown them.
- **Who:** a party member who does not lead, at the same stage as the leader. They see the leader's world, where the liches stand already, so
  their own page has nothing to show and says nothing. In their own world the liches were still hidden, and a death of somebody who is not in a
  character's own world is not theirs (finding 066): `quest.ondeath_not_own_world`. They had to do the fight again, alone. A player alone
  is not affected: their page does say it.
- **Which:** everything placed more than once that shows itself by a condition on the journal alone. Those that can be fought: the liches
  (`TR_ShrineDead`), the plague rats (`MS_CrimsonPlague`), the rats of `EB_Pest`, the werewolves of `BM_Ceremony1` and `BM_SkaalAttack`, the spriggans
  of `BM_Trees`, the draugr of `BM_Bloodskal01` and `CO_3`. Also five people who are listed twice because a script moves them.
  **Severity:** high: a step of the Tribunal main quest.
- **How it was found:** the quest matrix with two friends, played on the server without browsers, script classes on: ten refusals at
  `TR_ShrineDead` 50 in one run of all 772 plans. The step stopped for the friend, and passed when it was played again alone.
- **Root cause:** "exactly one placed" is there because a line or another script that shows a record touches one copy, and nobody knows which.
  A script that shows the object it is on runs on every copy.
- **Fix:** for such a script each placed copy is the character's. For all others the old rule stands. A copy that died stays dead.
- **Not changed:** a login. Who took the stage before this fix gets them with the next stage of that quest, or from their own page when
  they come alone.
- **Proof:** `severalofakind1648.test.ts`, on the real server: both friends have all of them, and the friend's own world agrees with the leader's; red
  before the fix. The model's party run: see the ticket. Not played in a browser.
- **Needs:** a server (peer image) rebuild. **Ticket:** OT3-3041.
