# 2469: the siege was over, and some of its werewolves still stood beside Korst

- **Where:** the server: `server/src/core/worldstate.ts` (whose a copy's death is), `server/src/core/quests.ts` (`creditParty`), `server/src/phase/effectcheck.ts`
  (`gatedEnables`: the wolves are shown from stage 10 on).
- **What the player notices:** Bloodmoon's main quest, `BM_SkaalAttack`, two friends in a party. One of them missed some of the seven deaths of the siege, but has the
  leader's stages. When they come into the village alone to speak with Korst Wind-Eye (30, 40 or 50), the werewolves they missed are alive there, 330 to 1,310 units from
  him. Each is level 50 with 337 health, and six of the seven attack on sight (Fight 90).
- **Who:** a friend who came out of the Greathall late, or whose page was closed for part of the fight. **Severity:** medium: the quest does not lock and nothing is lost, but
  a normal character alone will probably be killed there again and again.
- **Root cause:** a death counts for a friend only if they are in sight at that moment. A stage reaches further: whoever is near when it is written, and for up to 30 minutes
  somebody whose page closed beside the leader ([1560](1560-the-friend-whose-page-reloads.md)). In the original nobody passes 20 with a wolf alive, so nothing takes the rest away.
- **Shown** with test clients and a stand-in simulator on the server at `77ebcda58`, retail tables, script classes on (24 December). Not played in a browser:

| The friend during the siege | Their stage | Wolves alive in their own world |
|---|---|---|
| beside the leader throughout, or lying dead in the village | 30 | none |
| still in the Greathall for the first two deaths | 30 | **2** |
| page closed after three deaths, back after stage 20 | 30 | **4** |
| far away after three deaths | 10 | 4: their own siege, correct |
| in the Greathall throughout | 10 | 7: their own siege, correct |

- They are still there after a new login. The server takes 40 and 50 with them alive, and the friend's own kills of them count.
- **The pair in the Greathall:** a friend who logs out between the two deaths keeps one of them alive in there. By the script it gets no order to attack any more (`SkaalAttack` 4; read).
- **The run that raised the question:** `s2240` on 24 December: a player at the same stage and with the same `SkaalAttack` 4 was killed eight times in the village. The scenario had
  skipped the siege, so all seven stood there. It shows how deadly they are, not how one gets there in play.
- **Way out:** come back in the party of the friend who fought, that friend leading and near: then the leader's village is shown, without wolves (shown with the test clients). Or
  kill them. Whoever dies wakes up in the last temple town they visited, else at a shrine, else where they fell.
- **Live (`8093645c`):** has it, and worse: with script classes off the friend kept all seven even beside the leader throughout
  ([631](631-friends-copy-kill-roster-order.md), mended since). The closed page was not reached on live.
- **Fix:** open, **decided: January** (OT3-3465). Suggested, server only: once a character holds stage 20 or more, each of the seven still alive in their own world counts as dead,
  without a body, when the stage is credited and again at the login. Only these seven; the pair in the Greathall stays as it is.
- **Red tests to write first:** the first two deaths missed; the page closed after three deaths, also at the next login; and a friend still at stage 10 keeps their own siege.
