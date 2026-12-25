# 1000: the friend credited with the end of the Blight kept the blight storms over Red Mountain

| | |
|---|---|
| Area | parties, main quest, Tribunal, weather |
| Severity | medium: nothing is blocked, but the main quest's visible reward never comes for one of the two |
| Who | a party member beside the one who destroys the Heart, or who sets the weather machine in Bamz-Amschend |
| Ticket | OT3-2228 |

**Where.** `server/src/core/quests.ts creditParty`, `server/src/core/weather.ts`, `server/tools/scan-quests.mjs`.

**What.** Two friends finish the main quest side by side. Both journals reach `C3_DestroyDagoth` 20. The one who struck
the Heart walks out under clear skies. For the friend the blight storms over Red Mountain went on, for good. The same
for the ash storm over Mournhold (`TR_ShowPower` 95): one of the two never saw it.

**How to reproduce.** Two friends in a party, both with `C3_DestroyDagoth` 5, in Akulakhan's Chamber. One destroys the
Heart and goes to the door. Look at the friend's weather overrides, or at the sky over Red Mountain once the two are no
longer in one party (a follower sees the sky of the friend they follow).

**Root cause.** The sky a quest script sets is the running character's own (OT3-278). `EndGame` and `TR_WeathMachine` run
on the engine of the one who wrote the stage. Party credit hands on the stage's globals, items, spells, topics and
scripts, but not its sky.

**Fix.** The scanner lists the sky (`ModRegion`, `ChangeWeather`) in the same block as a stage: `phase-quests.json` `sky`.
In the retail game these are the two stages above. Party credit writes it on the member and tells their engine at once
(`quest.party_credit_sky`). With `[sharing] weatherOverrides = "shared"` nothing changes.

**Not done.** A character credited before this fix keeps the storms: the record does not say who was credited.

**Proof.** `server/test/skycredit1000.test.ts` failed before and passes after; it also lists the retail stages. Not run
in a browser: s2059 reads both friends' skies after the Heart.

**Needs.** A server and tables rebuild (peer image). No engine rebake.
