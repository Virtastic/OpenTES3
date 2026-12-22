# 1001: Almalexia stayed hidden for good from the friend credited with the Mazed Band

| | |
|---|---|
| Area | parties, Tribunal main quest, people shown by a quest |
| Severity | high: the Tribunal main quest cannot be finished alone after it |
| Who | a party member who stood beside the one who brought the Mazed Band to Gavas Drin and to Almalexia |
| Ticket | OT3-2294 |

**Where.** `server/src/phase/effectcheck.ts buildEffectTables` (gatedEnables), `server/src/core/quests.ts creditParty`.

**What.** Two friends bring the band. One talks to Gavas Drin, asks to speak with Almalexia directly and gives it to her.
Both journals read `TR_MazedBand` 100. While the two stand together the friend sees Almalexia in the world of the one they
follow. On their own they find the High Chapel empty: no coherer for A Show of Power, no Blade of Nerevar, no way to the
Clockwork City. With the friend as the party's leader she is missing for both as soon as they stand there together.

**How to reproduce.** Two friends in a party, both with `TR_MazedBand` 80. One asks Gavas Drin about the band (90) and then
"speak with her directly", and gives it to Almalexia (100). The party ends. The other enters the High Chapel.

**Root cause.** Two things together.

1. `almaScript` hides her below `TR_MazedBand` 90 and has no Enable. In the whole game one line brings her back (INFO
   640775832622819308). It writes no stage, so the tables file its Enable as belonging to none, and an effect of no stage
   goes to the one who caused it only. Gavas says that line only below 100. A friend credited with 100 can never hear it.
2. The enables the server derives from a stage (OT3-676, OT3-681, OT3-794) ran for the one who wrote the stage. The
   credited friend had them only through the sharing of the writer's effect, which an effect of no stage does not have.

**Fix.** Her own gate gives her: from `TR_MazedBand` 90 until the later Disable of her own script (`TR_SothaSil` 70). This is
what the original game shows to a player who first enters the chapel at 90, when nothing has hidden her yet. It is derived at
the stage and at the next join, so a character who lost her before this fix has her back. The derived enables now run for a
credited friend as for the writer. In the retail game she is the only person in this case.

**Proof.** `server/test/hiddenspeaker1001.test.ts`: a server with two clients in a party, led by the one or by the other. The
friend's own world held nothing on her before; it holds her after. Each half of the fix alone leaves it failing. The retail
masters list exactly one such person. Not run in a browser: s2060 has the friend speak to her.

**Needs.** A server rebuild (peer image). No engine rebake, no new tables.
